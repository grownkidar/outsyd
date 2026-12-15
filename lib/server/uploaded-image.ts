import 'server-only';

import sharp from 'sharp';
import { RequestError } from './db';
import { readBody } from './request-body';

export async function uploadedWebp(request:Request,{maxBytes,width,height,quality}:{
  maxBytes:number;width:number;height:number;quality:number;
}) {
  const body = await readBody(request,maxBytes,'Choose an image smaller than '+(maxBytes/1048576)+' MB.');
  try {
    const source = sharp(body,{limitInputPixels:20000000});
    if (!['jpeg','png','webp'].includes((await source.metadata()).format ?? '')) throw new Error();
    return await source.rotate().resize(width,height,{fit:'cover'}).webp({quality}).toBuffer();
  } catch {throw new RequestError('Choose a valid JPG, PNG or WebP image.',400);}
}
