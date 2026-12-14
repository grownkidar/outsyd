import { createHash,randomUUID } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const {SUPABASE_URL,SUPABASE_SECRET_KEY} = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error('Connect the project before syncing media.');
const db = createClient(SUPABASE_URL,SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const publicBucket = db.storage.from('outsyd-media');
const privateBucket = db.storage.from('outsyd-avatars');
const types = {'.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
const directory = new URL('../public/media/',import.meta.url);

async function upload(asset) {
  let content = await readFile(new URL(asset,directory));
  if (asset.startsWith('avatar-')) content = await sharp(content).resize(320,320,{fit:'cover'}).png().toBuffer();
  const {error} = await publicBucket.upload(asset,content,{
    contentType:types[extname(asset)],cacheControl:'3600',upsert:true,
  });
  if (error) throw new Error('Could not upload '+asset+' to Outsyd Storage.');
}

async function moveAvatars() {
  let total=0;
  while (true) {
    const {data,error} = await db.from('profiles').select('privy_did,avatar,updated_at').like('avatar','data:image/webp;base64,%').limit(100);
    if (error) throw new Error('Could not list legacy profile images.');
    if (!data.length) return total;
    let progress = 0;
    for (const {privy_did,avatar,updated_at} of data) {
      const filename = createHash('sha256').update(privy_did).digest('hex')+'/'+randomUUID()+'.webp';
      const {error:uploadError} = await privateBucket.upload(filename,Buffer.from(avatar.split(',')[1],'base64'),{contentType:'image/webp'});
      if (uploadError) throw new Error('Could not move a legacy profile image into private storage.');
      const {data:updated,error:writeError} = await db.from('profiles').update({avatar:'storage:'+filename,updated_at:new Date().toISOString()})
        .eq('privy_did',privy_did).eq('updated_at',updated_at).select('privy_did').maybeSingle();
      if (writeError) throw new Error('Could not update a legacy profile image reference.');
      if (updated) progress++;
      else await privateBucket.remove([filename]);
    }
    if (!progress) return total;
    total += progress;
  }
}

const files = (await readdir(directory)).filter((name)=>Object.hasOwn(types,extname(name)));
await Promise.all(files.map(upload));
const migrated = await moveAvatars();
console.log(JSON.stringify({publicAssets:files.length,privateAvatarsMigrated:migrated}));
