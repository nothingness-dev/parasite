const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shell = path.join(root, 'public', 'index.html');

function renderGamePage() {
  const included = new Set();
  function expand(source) {
    return source.replace(/^[ \t]*{{> ([a-z-]+(?:\/[a-z-]+)*)}}[ \t]*\r?$/gm, (_, name) => {
      if (included.has(name)) throw new Error(`Repeated game view: ${name}`);
      included.add(name);
      return expand(readFileSync(path.join(root, 'views', `${name}.html`), 'utf8').trimEnd());
    });
  }

  const html = expand(readFileSync(shell, 'utf8'));
  const manifest = path.join(root, 'public', 'build', 'manifest.json');
  if (!require('node:fs').existsSync(manifest)) return html;
  const entry = JSON.parse(readFileSync(manifest, 'utf8'))['client/main.ts'];
  const styles = (entry.css || []).map(file => '<link rel="stylesheet" href="/build/'+file+'">');
  return html.replace('</head>', styles.join('\n')+'</head>')
    .replace('</body>', '<script type="module" src="/build/'+entry.file+'"></script></body>');
}

let productionPage;
function serveGamePage(_req, res) {
  const html = process.env.NODE_ENV === 'production'
    ? (productionPage ??= renderGamePage())
    : renderGamePage();
  res.type('html').send(html);
}

module.exports = { renderGamePage, serveGamePage };
