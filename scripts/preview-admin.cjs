// npm run preview:admin — the admin panel on this computer with sample data, no database or
// staff account needed (js/admin-preview.js). Stop it with Ctrl+C.
const { exec } = require('node:child_process');
process.env.PORT = process.env.PORT || '4174';
require('../tests/static-server.cjs');
const role = (process.argv[2] || 'owner').toLowerCase();
const url = `http://127.0.0.1:${process.env.PORT}/admin/index.html?preview=1${role === 'owner' ? '' : '&role=' + encodeURIComponent(role)}#/analytics`;
console.log('\nZed Supply admin preview (sample data, nothing is saved or sent)\n');
console.log('  Open: ' + url);
console.log('  Another role: npm run preview:admin -- finance   (operations, support, catalogue, finance)');
console.log('  Stop: Ctrl+C\n');
if (!process.env.NO_OPEN) {
  const open = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(open, () => { /* if no browser opens, use the address above */ });
}
