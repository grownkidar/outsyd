import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { eventCollectibles,exportCollectibleShipments,saveCollectible } from '@/lib/server/collectibles';
import { answer,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { ownEvent } from '@/lib/server/promoter-workspace';
import { readBody } from '@/lib/server/request-body';
import { limitRequest } from '@/lib/server/request-limits';
import { uploadedWebp } from '@/lib/server/uploaded-image';

const details = z.object({title:z.string().trim().min(1).max(100),quantity:z.coerce.number().int().min(1).max(10000)});
const exportPage = z.object({after:z.uuid().nullable(),cutoff:z.iso.datetime({offset:true}).nullable()});
const uuid = z.uuid();
const maxImage = 3*1048576;

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const params = new URL(request.url).searchParams;
    const event = uuid.nullable().safeParse(params.get('event'));
    if (!event.success) throw new RequestError('Choose an event.',400);
    if (params.get('view')==='export') {
      const page = exportPage.safeParse({after:params.get('after'),cutoff:params.get('cutoff')});
      if (!page.success || (page.data.after && !page.data.cutoff)) throw new RequestError('Invalid collectible export page.',400);
      return exportCollectibleShipments(did,event.data ?? undefined,page.data.after ?? undefined,page.data.cutoff ?? undefined);
    }
    if (!event.data) throw new RequestError('Choose an event.',400);
    return {campaigns:await eventCollectibles(did,event.data)};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const event = uuid.safeParse(new URL(request.url).searchParams.get('event'));
    if (!event.success) throw new RequestError('Choose an event.',400);
    await ownEvent(did,event.data);
    await limitRequest(did,'image-upload');
    const body = await readBody(request,maxImage+16384,'Choose a collectible image smaller than 3 MB.');
    const form = await new Response(new Uint8Array(body),{
      headers:{'Content-Type':request.headers.get('content-type') ?? ''},
    }).formData().catch(()=>null);
    const fields = details.safeParse({title:form?.get('title'),quantity:form?.get('quantity')});
    if (!fields.success) throw new RequestError('Enter a collectible name and a quantity of 1–10,000.',400);
    const photo = form?.get('image');
    const image = photo instanceof File && photo.size ? await uploadedWebp(new Request(request.url,{method:'POST',body:photo}),
      {maxBytes:maxImage,width:640,height:480,quality:85}) : null;
    return saveCollectible(did,event.data,fields.data.title,fields.data.quantity,image);
  });
}
