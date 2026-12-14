import { mkdir,readFile,writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { proPlans } from '../../lib/pro-plans.ts';

const source = new URL('../../public/media/',import.meta.url);
const output = new URL('./dist/',import.meta.url);
const iconSheet = await readFile(new URL('outsyd-nav.svg',source),'utf8');
const icons = Object.fromEntries([...iconSheet.matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)"[^>]*>(.*?)<\/symbol>/gs)]
  .map(([,id,viewBox,paths])=>[id,{viewBox,paths}]));

async function image(filename,width,height) {
  const buffer = await sharp(await readFile(new URL(filename,source)))
    .resize(width,height,{fit:'cover'}).jpeg({quality:82}).toBuffer();
  return buffer.toString('base64');
}

const [avatar,hero,music,nightlife,culture,tech,workout,desktopHero,basic,premium,darkMark,lightMark,plugin] = await Promise.all([
  image('avatar-male.png',96,96),image('hero.jpg',720,720),image('music.jpg',480,250),
  image('nightlife.jpg',480,250),image('culture.jpg',480,250),image('tech.jpg',480,250),image('workout.jpg',480,250),
  image('hero.jpg',1200,391),image('pro-basic-cover.webp',1110,740),image('pro-premium-cover.webp',1110,740),
  readFile(new URL('outsyd-mark-dark.svg',source),'utf8'),readFile(new URL('outsyd-mark.svg',source),'utf8'),
  readFile(new URL('./canvas.js',import.meta.url),'utf8'),
]);
const assets = {icons,avatar,hero,photos:[music,nightlife,culture],desktopHero,desktopPhotos:[culture,tech,workout,music,nightlife],
  wordmarks:{dark:darkMark,light:lightMark},plans:proPlans,proArtwork:{basic,premium}};
await mkdir(output,{recursive:true});
await writeFile(new URL('code.js',output),'const assets = '+JSON.stringify(assets)+';\n'+plugin);
await writeFile(new URL('manifest.json',output),JSON.stringify({
  name:'Outsyd App Screens',id:'1401663445540024268',api:'1.0.0',main:'code.js',editorType:['figma'],
  documentAccess:'dynamic-page',networkAccess:{allowedDomains:['none']},
},null,2)+'\n');
console.log('Figma development manifest ready in design/figma/dist.');
