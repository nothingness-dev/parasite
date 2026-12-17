// A production install can run with only runtime dependencies and a prebuilt client.
const {existsSync} = require('node:fs');
const {execFileSync} = require('node:child_process');
const ready = existsSync('public/build/manifest.json');
if (!ready || process.env.NODE_ENV !== 'production' && existsSync('node_modules/vite/bin/vite.js')) {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js','build'], {stdio:'inherit'});
}
require('../server.js');

