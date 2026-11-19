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

  return expand(readFileSync(shell, 'utf8'));
}

let productionPage;
function serveGamePage(_req, res) {
  const html = process.env.NODE_ENV === 'production'
    ? (productionPage ??= renderGamePage())
    : renderGamePage();
  res.type('html').send(html);
}

module.exports = { renderGamePage, serveGamePage };
