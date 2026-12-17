import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { promoterEventSchema,promoterProfileSchema } from '@/lib/promoter';
import { normalizeUsername,usernamePattern } from '@/lib/profile';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { promoterEarnings,syncPromoterPayment } from '@/lib/server/promoter-earnings';
import { attendeeExport,changeTeam,checkInPromoterTicket,createEventActivationLink,distribute,eventActivationReport,eventForActivationLink,eventTools,promoterDashboard,requirePro,saveDiscount,savePromoterAvatar,savePromoterEvent,savePromoterProfile,saveTicketVenue } from '@/lib/server/promoter-workspace';
import { uploadedWebp } from '@/lib/server/uploaded-image';
import { limitRequest } from '@/lib/server/request-limits';
import { createHash } from 'node:crypto';

const uuid = z.uuid();
const username = z.string().transform(normalizeUsername).refine((value)=>usernamePattern.test(value));
const actions = z.discriminatedUnion('action',[
  z.object({action:z.literal('profile'),value:promoterProfileSchema}),
  z.object({action:z.literal('remove-avatar')}),
  z.object({action:z.literal('event'),value:promoterEventSchema}),
  z.object({action:z.literal('sync-payment'),id:uuid}),
  z.object({action:z.literal('ticket-venue'),event:uuid,venue:z.string().trim().min(2).max(300)
    .refine(value=>!/\p{Cc}/u.test(value),'Enter the venue on a single line.').nullable()}),
  z.object({action:z.literal('team'),event:uuid,username,remove:z.boolean()}),
  z.object({action:z.literal('discount'),event:uuid,value:z.object({
    code:z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,20}$/),percent:z.number().int().min(1).max(50),
    max_uses:z.number().int().min(1).max(10000),expires_at:z.iso.datetime().nullable(),active:z.boolean(),
  })}),
  z.object({action:z.literal('distribution'),id:uuid,event:uuid,tier:uuid,people:z.array(username).min(1).max(20)
    .refine((values)=>new Set(values).size===values.length,'Enter each username once.')}),
  z.object({action:z.literal('activation-link'),event:uuid}),
  z.object({action:z.literal('check-in'),link:uuid,code:z.string().trim().min(1).max(420)}),
]);

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const params = new URL(request.url).searchParams;
    const view = params.get('view');
    if (view==='scanner') {
      const link = uuid.safeParse(params.get('link'));
      if (!link.success) throw new RequestError('Open the scanner link from your promoter.',400);
      const {title} = await eventForActivationLink(did,link.data);
      return {title};
    }
    if (view==='tools' || view==='export') {
      const event = uuid.safeParse(params.get('event'));
      if (!event.success) throw new RequestError('Choose an event.',400);
      return view==='tools' ? eventTools(did,event.data) : attendeeExport(did,event.data);
    }
    const page = z.coerce.number().int().min(0).max(10000).safeParse(params.get('page') ?? '0');
    if (!page.success) throw new RequestError('Invalid page.',400);
    if (view==='earnings') {
      const event = uuid.nullable().safeParse(params.get('event'));
      if (!event.success) throw new RequestError('Choose an event.',400);
      return promoterEarnings(did,event.data,page.data);
    }
    if (view==='activations') {
      const event = uuid.safeParse(params.get('event'));
      if (!event.success) throw new RequestError('Choose an event.',400);
      return eventActivationReport(did,event.data,page.data);
    }
    return promoterDashboard(did,page.data);
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const upload = new URL(request.url).searchParams.get('upload');
    if (upload==='avatar' || upload==='cover') await limitRequest(did,'image-upload');
    if (upload==='avatar') {
      await requirePro(did,'basic');
      const image = await uploadedWebp(request,{maxBytes:3*1048576,width:480,height:480,quality:82});
      return savePromoterAvatar(did,image);
    }
    if (upload==='cover') {
      await requirePro(did);
      const image = await uploadedWebp(request,{maxBytes:4*1048576,width:1440,height:840,quality:82});
      const digest = createHash('sha256').update(did).update(image).digest('hex');
      const path = 'promoter-events/'+digest+'.webp';
      const bucket = db().storage.from('outsyd-media');
      const {error} = await bucket.upload(path,image,{contentType:'image/webp',upsert:true,cacheControl:'3600'});
      if (error) throw error;
      return {url:bucket.getPublicUrl(path).data.publicUrl};
    }
    const parsed = actions.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError(parsed.error.issues[0]?.message ?? 'Check the form and try again.',400);
    const input = parsed.data;
    await limitRequest(did,input.action==='check-in' ? 'check-in' : input.action==='sync-payment' ? 'payout-bank' : 'promoter-edit');
    switch (input.action) {
      case 'profile': return savePromoterProfile(did,input.value);
      case 'remove-avatar': return savePromoterAvatar(did,null);
      case 'event': return savePromoterEvent(did,input.value);
      case 'sync-payment': return syncPromoterPayment(did,input.id);
      case 'ticket-venue': await saveTicketVenue(did,input.event,input.venue); break;
      case 'team': await changeTeam(did,input.event,input.username,input.remove); break;
      case 'discount': await saveDiscount(did,input.event,input.value); break;
      case 'distribution': return distribute(did,input.id,input.event,input.tier,input.people);
      case 'activation-link': return createEventActivationLink(did,input.event);
      case 'check-in': return checkInPromoterTicket(did,input.link,input.code);
    }
    return {saved:true};
  });
}

