import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const publicAssets: Record<string,string> = {
  'outsyd-nav.svg':'image/svg+xml',
  'outsyd-mark.svg':'image/svg+xml',
  'outsyd-mark-dark.svg':'image/svg+xml',
  'avatar-male.png':'image/png',
  'avatar-female.png':'image/png',
  'outsyd-tee.webp':'image/webp',
  'outsyd-cap.webp':'image/webp',
  'pro-free.webp':'image/webp',
  'pro-free-cover.webp':'image/webp',
  'pro-basic.webp':'image/webp',
  'pro-premium.webp':'image/webp',
  'pro-basic-cover.webp':'image/webp',
  'pro-premium-cover.webp':'image/webp',
  'hero.jpg':'image/jpeg',
  'music.jpg':'image/jpeg',
  'nightlife.jpg':'image/jpeg',
  'culture.jpg':'image/jpeg',
  'tech.jpg':'image/jpeg',
  'workout.jpg':'image/jpeg',
};

export async function GET(
  _request: Request,
  {params}: {params:Promise<{asset:string}>},
) {
  const {asset} = await params;
  if (!Object.hasOwn(publicAssets,asset)) return new Response(null,{status:404});
  const contentType = publicAssets[asset];
  const headers = {'Content-Type':contentType,'X-Content-Type-Options':'nosniff'};
  const project = process.env.SUPABASE_URL;
  if (project) {
    const url = new URL('/storage/v1/object/public/outsyd-media/'+asset,project);
    const image = await fetch(url,{next:{revalidate:3600},signal:AbortSignal.timeout(1500)})
      .then(response=>response.ok ? response.arrayBuffer() : null).catch(()=>null);
    if (image) return new Response(image,{headers:{...headers,'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400'}});
  }
  try {
    const file = createReadStream(join(process.cwd(),'public','media',asset));
    await new Promise<void>((resolve,reject)=>{
      file.once('open',()=>resolve());
      file.once('error',reject);
    });
    return new Response(Readable.toWeb(file) as ReadableStream,{headers:{...headers,'Cache-Control':project ? 'public, max-age=60' : 'public, max-age=3600'}});
  } catch { return new Response(null,{status:404}); }
}
