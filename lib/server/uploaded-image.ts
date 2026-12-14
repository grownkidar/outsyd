import 'server-only';

import sharp from 'sharp';
import { RequestError } from './db';

export async function uploadedWebp(request:Request,{maxBytes,width,height,quality}:{
  maxBytes:number;width:number;height:number;quality:number;
}) {
  const tooLarge = ()=>new RequestError('Choose an image smaller than '+(maxBytes/1048576)+' MB.',413);
  if (Number(request.headers.get('content-length'))>maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError('Choose a JPG, PNG or WebP image.',400);
  const chunks:Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes+=part.value.byteLength;
      if (bytes>maxBytes) throw tooLarge();
      chunks.push(part.value);
    }
  } finally {await reader.cancel().catch(()=>null);}
  try {
    const source = sharp(Buffer.concat(chunks),{limitInputPixels:20000000});
    if (!['jpeg','png','webp'].includes((await source.metadata()).format ?? '')) throw new Error();
    return await source.rotate().resize(width,height,{fit:'cover'}).webp({quality}).toBuffer();
  } catch {throw new RequestError('Choose a valid JPG, PNG or WebP image.',400);}
}
