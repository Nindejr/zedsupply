// node scripts/print-logo.cjs — makes assets/brand/logo-print.png, the logo for printed pages,
// downloaded charts and the manuals. The official logo (assets/brand/logo-original-3d-dark.webp)
// is made for dark backgrounds, so it sits on the Royal Signature's dark navy band with the Zambian flag stripe
// and the gold line underneath. The band is part of the picture, so it prints even when the
// browser leaves out background colours. Run it again only if the official logo changes.
const sharp = require('sharp');
const path = require('node:path');

const root = path.join(__dirname, '..');
const W = 520, BAND = 146, H = BAND + 8, R = 14;
const stripe = [['#198A00', 0.64], ['#DE2010', 0.12], ['#000000', 0.12], ['#EF7D00', 0.12]];
let x = 0;
const flag = stripe.map(([c, share]) => { const w = W * share, r = `<rect x="${x.toFixed(1)}" y="${BAND}" width="${w.toFixed(1)}" height="6" fill="${c}"/>`; x += w; return r; }).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <clipPath id="c"><rect width="${W}" height="${H}" rx="${R}"/></clipPath>
  <g clip-path="url(#c)"><rect width="${W}" height="${BAND}" fill="#081B33"/>${flag}<rect y="${BAND + 6}" width="${W}" height="2" fill="#E7AE34"/></g>
</svg>`;

async function printLogo() {
  const input = await sharp(path.join(root, 'assets/brand/logo-original-3d-dark.webp')).resize(450).png().toBuffer();
  const info = await sharp(Buffer.from(svg))
    .composite([{ input, left: 35, top: 5 }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(root, 'assets/brand/logo-print.png'));
  console.log('Wrote assets/brand/logo-print.png', info.size, 'bytes');
}
printLogo();
