const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { gzipSync } = require('node:zlib')
const { renderGamePage } = require('./server/game-page')
const root = path.join(__dirname, 'public')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'build/manifest.json'), 'utf8'))
const initial = new Set()
function entry(key) {
  const chunk = manifest[key]
  assert(chunk, 'Missing manifest record ' + key)
  if (initial.has(chunk.file)) return
  initial.add(chunk.file)
  for (const name of [...(chunk.css || []), ...(chunk.assets || [])]) initial.add(name)
  for (const key of chunk.imports || []) entry(key)
}
entry('client/main.ts')
for (const part of Object.values(manifest)) {
  assert(fs.existsSync(path.join(root, 'build', part.file)), part.file)
  for (const key of part.dynamicImports || []) assert(manifest[key], key)
}
const totals = new Map()
function add(group, bytes) {
  const bucket = totals.get(group) || { bytes: 0, gzip: 0 }
  bucket.bytes += bytes.length
  bucket.gzip += gzipSync(bytes, { level: 6 }).length
  totals.set(group, bucket)
}
// Count embedded data with its containing file. Conservatively allow for every
// legacy asset on first load, including the synthesized sound implementation.
add('html', Buffer.from(renderGamePage()))
for (const file of fs.readdirSync(root, { recursive: true })) {
  const absolute = path.join(root, file)
  const name = file.split(path.sep).join('/')
  if (!fs.statSync(absolute).isFile() || name === 'index.html' || name === 'build/manifest.json')
    continue
  const group = name.startsWith('build/')
    ? initial.has(name.slice(6))
      ? 'entry'
      : 'lazy'
    : path.extname(file).slice(1)
  add(group, fs.readFileSync(absolute))
}
add(
  'socket.io',
  fs.readFileSync(path.resolve(require.resolve('socket.io'), '../../client-dist/socket.io.js')),
)
const sum = (key) => [...totals.values()].reduce((n, group) => n + group[key], 0)
const first = sum('bytes') - (totals.get('lazy')?.bytes || 0)
console.table(Object.fromEntries(totals))
console.log(
  'Initial upper bound',
  first,
  'runtime bytes',
  sum('bytes'),
  'gzip level 6 per file',
  sum('gzip'),
)
assert(first < 3000000, 'Initial payload exceeds 3 MB')
assert(sum('bytes') < 10000000, 'Runtime exceeds 10 MB')
