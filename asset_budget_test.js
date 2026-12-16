const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const {renderGamePage} = require('./server/game-page');
const root = path.join(__dirname,'public');
const totals = new Map();

function add(group, bytes) {
  const bucket=totals.get(group)||{bytes:0,gzip:0};
  bucket.bytes+=bytes.length;
  bucket.gzip+=gzipSync(bytes,{level:6}).length;
  totals.set(group,bucket);
}
function visit(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())visit(file);
    else if(file!==path.join(root,'index.html')){
      add(path.extname(file).slice(1),fs.readFileSync(file));
    }
  }
}
add('html',Buffer.from(renderGamePage()));
visit(root);
add('socket.io',fs.readFileSync(path.resolve(require.resolve('socket.io'),'../../client-dist/socket.io.js')));
const sum=key=>[...totals.values()].reduce((n,group)=>n+group[key],0);
console.table(Object.fromEntries(totals));
console.log('Raw bytes',sum('bytes'),'gzip level 6 per file',sum('gzip'));
assert.ok(sum('bytes')<10000000,'The runtime budget is 10 MB');
