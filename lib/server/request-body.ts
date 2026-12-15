import 'server-only';

import { RequestError } from './db';

export async function readBody(request: Request, maxBytes: number, message = 'This request is too large.') {
  if (Number(request.headers.get('content-length')) > maxBytes) throw new RequestError(message, 413);
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) return Buffer.concat(chunks,size);
      size += value.byteLength;
      if (size > maxBytes) throw new RequestError(message, 413);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(()=>null);
  }
}

export async function readJson(request: Request) {
  const body = await readBody(request,128*1024);
  try { return JSON.parse(body.toString('utf8')) as unknown; }
  catch { return null; }
}
