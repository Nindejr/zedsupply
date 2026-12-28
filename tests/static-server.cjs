// Local-only server for the browser tests and the admin preview (npm run preview:admin). It never
// serves business files, keys, source control or SQL.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
http.createServer((req, res) => {
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html'; }
  catch { res.writeHead(400).end(); return; }
  if (name.endsWith('/')) name += 'index.html';
  // The admin preview's sample analytics figures, as a script (the admin page only runs its own
  // scripts and only connects to Supabase). Served here, never by the published sites.
  if (name === 'admin/preview-data.js') {
    fs.readFile(path.join(root, 'tests/browser/admin-preview-analytics.json'), 'utf8', (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      res.end('window.ZSAdminPreviewData = ' + JSON.stringify(JSON.parse(data)) + ';\n');
    });
    return;
  }
  const file = path.resolve(root, name);
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (!file.startsWith(root + path.sep) || !/^(assets\/|css\/|js\/|shop\/(?:index\.html|(?:departments|products|guides)\/[a-zA-Z0-9_-]+\/index\.html)$|(?:index|help|privacy|terms|404)\.html$|admin\/index\.html$|sw\.js$|manifest\.webmanifest$)/.test(relative)) {
    res.writeHead(404).end(); return;
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
  });
}).listen(Number(process.env.PORT) || 4173, '127.0.0.1');
