// Build the official web assets from the approved Royal Signature and crown.
const sharp = require('sharp');
const fs = require('node:fs');
async function main() {
  const navy = '#081B33';
  const full = 'assets/brand/logo-original-3d-dark.webp', mark = 'assets/brand/royal-mark.svg';
  await sharp(mark).resize(400).webp({lossless:true}).toFile('assets/brand/mark-original-3d.webp');
  const crown = fs.readFileSync('assets/brand/royal-crown.svg','utf8').replace('</defs>', '</defs><rect width="1000" height="1000" rx="185" fill="'+navy+'"/>');
  fs.writeFileSync('assets/favicon.svg', crown);
  await sharp(Buffer.from(crown)).resize(32).png().toFile('assets/favicon.png');
  for (const [name,size] of [['icon-192',192],['icon-512',512],['apple-touch-icon',180],['og-image',1200]]) {
    const wide = name === 'og-image', height = wide ? 630 : size;
    const input = await sharp(wide ? full : mark).resize(wide ? 1020 : Math.round(size*.86)).png().toBuffer();
    const dest = sharp({create:{width:size,height,channels:3,background:navy}}).composite([{input}]);
    if (wide) await dest.jpeg({quality:95,chromaSubsampling:'4:4:4'}).toFile('assets/og-image.jpg');
    else await dest.png().toFile('assets/'+name+'.png');
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
