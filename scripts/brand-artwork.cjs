// Exact branding of existing artwork, explicitly requested by the owner.
// Originals are private source material in git-ignored Business/, never public derivatives.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const backupRoot = path.join(root, 'Business', 'brand-assets', 'artwork-originals');
const manifestPath = path.join(root, 'assets', 'branding-manifest.json');

const method = 'ribbon-v2';
function overlay(width, height, department, notice, transparent, icon) {
  const stamp = (x,y,w,opacity) => '<image xlink:href="' + icon + '" x="'+x+'" y="'+y+'" width="'+w+'" height="'+w*.53+'" opacity="'+opacity+'"/>';
  let marks = '';
  if (notice) {
    marks = stamp(transparent ? 46 : 102, transparent ? 24 : 124, 48, .96);
  } else {
    const stepX = department ? width/2 : width/3, stepY = height/3;
    const size = Math.min(stepX*.46,stepY*.72);
    for (let row=0;row<3;row++) {
      for (let col=0;col<(department ? 2 : 3);col++) {
        const x = stepX*(col+.5), y = stepY*(row+.5);
        marks += '<g transform="translate('+x+' '+y+') rotate(-18)">'+stamp(-size/2,-size*.265,size,department ? .42 : .16)+'</g>';
      }
    }
    if (!department) {
      const w = Math.min(width*.16,height*.24);
      marks += stamp(width-w-width*.03,height-w*.53-height*.03,w,.94);
    }
  }
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+width+'" height="'+height+'">'+marks+'</svg>');
}

async function main() {
  const icon = 'data:image/png;base64,' + (await sharp(path.join(root,'assets/brand/mark-original-3d.webp')).png().toBuffer()).toString('base64');
  const previous = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')).assets : [];
  const catalogue = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root,'js/catalogue-sample.js'),'utf8'),catalogue);
  const samplePaths = new Set();
  function sampleImages(value) {
    if (typeof value === 'string' && value.startsWith('assets/products/') && value.endsWith('.webp')) samplePaths.add(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(sampleImages);
  }
  sampleImages(catalogue.window.ZS_SAMPLE.products);
  const rows = [];
  for (const dir of ['assets/products', 'assets/categories-3d', 'assets/banners']) {
    for (const name of fs.readdirSync(path.join(root, dir), { recursive: true }).filter(n => n.endsWith('.webp'))) {
      const relative = (dir + '/' + name).replaceAll('\\', '/');
      if (dir === 'assets/products' && !samplePaths.has(relative) && !relative.startsWith('assets/products/demo/') && !previous.some(r => r.path === relative)) continue;
      const target = path.join(root, relative), original = path.join(backupRoot, relative);
      if (!target.startsWith(root + path.sep) || !original.startsWith(backupRoot + path.sep)) throw new Error('Invalid artwork path');
      const hash = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
      const old = previous.find(r => r.path === relative);
      // Idempotent: an already branded export is never stamped again.
      if (old && old.method === method && old.sha256 === hash) { rows.push(old); continue; }
      if (old && !fs.existsSync(original)) throw new Error('Missing private original: ' + relative);
      if (!fs.existsSync(original)) { fs.mkdirSync(path.dirname(original), { recursive: true }); fs.copyFileSync(target, original); }
      else if (old && old.sha256 !== hash) throw new Error('Artwork changed since branding: review before replacing ' + relative);
      const source = fs.readFileSync(original), meta = await sharp(source).metadata();
      if (old && old.sourceSha256 !== crypto.createHash('sha256').update(source).digest('hex')) throw new Error('Original changed: ' + relative);
      let mark = await sharp(overlay(meta.width, meta.height, dir.includes('categories'), relative.startsWith('assets/banners/notices/'), meta.hasAlpha, icon)).png().toBuffer();
      // Mask ribbons to the original silhouette; no mark or square is added to transparent space.
      if (meta.hasAlpha) mark = await sharp(mark).composite([{ input: source, blend: 'dest-in' }]).png().toBuffer();
      let output;
      for (const quality of [84, 80, 76, 72, 68]) {
        output = await sharp(source).composite([{ input: mark }]).webp({ quality, alphaQuality: 100 }).toBuffer();
        if (!dir.includes('products') && !dir.includes('categories') || output.length < 80000) break;
      }
      if ((dir.includes('products') || dir.includes('categories')) && output.length >= 80000) throw new Error('Artwork exceeds budget: ' + relative);
      fs.writeFileSync(target, output);
      rows.push({ path: relative, branding: 'ZED SUPPLY / ZS', method, width: meta.width, height: meta.height,
        bytes: output.length, sourceSha256: crypto.createHash('sha256').update(source).digest('hex'), sha256: crypto.createHash('sha256').update(output).digest('hex') });
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify({ brand: 'Zed Supply', version: 2, assets: rows }, null, 2) + '\n');
  console.log('Branded ' + rows.length + ' artwork files; private originals retained under Business/brand-assets/artwork-originals.');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
