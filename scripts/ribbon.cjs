// Archived predecessor. Keep its outputs separate from the official identity.
// Production sizing and compositing for the approved 2172 x 724 ribbon master.
// Run with node scripts/ribbon.cjs "path to Zed Supply ribbon monogram.png".
const sharp = require('sharp');
const fs = require('node:fs');
const navy = '#02162e';
async function main() {
  fs.mkdirSync('Business/brand-assets/legacy/assets/brand',{recursive:true});
  const {data, info} = await sharp(process.argv[2]).removeAlpha().ensureAlpha().raw().toBuffer({resolveWithObject:true});
  if (info.width !== 2172 || info.height !== 724) throw Error('Expected the approved 2172 x 724 source');
  // Remove the navy matte, retaining antialiased edges. Keep the lettering flat.
  for (let i=0; i<data.length; i+=4) {
    const x = i/4 % info.width, y = Math.floor(i/4/info.width);
    const a = x < 730 ? Math.min(1, Math.max(0, (Math.max(data[i+1]-22,data[i+2]-46)-9)/38))
      : Math.min(1, Math.max(0,(data[i]-16)/225));
    data[i+3] = Math.round(255*a);
    if (!a) continue;
    const gloss = x < 730 ? .14*Math.max(0,1-(y-211)/43) * Math.max(0,1-Math.abs(x-434)/410) : 0;
    [2,22,46].forEach((base,k)=>{
      const c = (data[i+k]-base*(1-a))/a;
      data[i+k] = Math.min(255,Math.max(0,Math.round(c+(255-c)*gloss)));
    });
  }
  const crop = width => sharp(data,{raw:info}).extract({left:142,top:210,width,height:296}).png().toBuffer();
  const full = await crop(1902), mark = await crop(584);
  const clear = {r:0,g:0,b:0,alpha:0};
  const fit = (input,width,height,background=clear) => sharp(input).resize(width,height,{fit:'contain',background});
  await fit(full,880,222).webp({lossless:true}).toFile('Business/brand-assets/legacy/assets/brand/logo-original-3d-dark.webp');
  await fit(mark,400,212).webp({lossless:true}).toFile('Business/brand-assets/legacy/assets/brand/mark-original-3d.webp');
  for(const [name,size] of [['icon-192',192],['icon-512',512],['apple-touch-icon',180],['favicon',32]]) {
    const w = Math.round(size*(size===32 ? .96 : .74));
    const input = await sharp(mark).resize(w).png().toBuffer();
    await sharp({create:{width:size,height:size,channels:3,background:navy}}).composite([{input}]).png().toFile('Business/brand-assets/legacy/assets/'+name+'.png');
  }
  const icon = await sharp(mark).resize(128).png().toBuffer();
  fs.writeFileSync('Business/brand-assets/legacy/assets/favicon.svg','<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 136 136"><rect width="136" height="136" rx="26" fill="'+navy+'"/><image width="128" height="66" x="4" y="35" xlink:href="data:image/png;base64,'+icon.toString('base64')+'"/></svg>\n');
  await sharp({create:{width:1200,height:630,channels:3,background:navy}}).composite([{input:await sharp(full).resize(1060).png().toBuffer()}]).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toFile('Business/brand-assets/legacy/assets/og-image.jpg');
}
main().catch(err=>{console.error(err);process.exitCode=1;});
