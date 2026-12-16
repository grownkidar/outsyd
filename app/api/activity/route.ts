import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer, RequestError } from '@/lib/server/db';
import { memberActivity } from '@/lib/server/member-activity';
import { changeMemberSettings,readMemberSettings,requireActiveMember,saveMemberPreferences } from '@/lib/server/member-settings';
import { promoterShipments,respondCollectible } from '@/lib/server/collectibles';
import { markTicketViewed } from '@/lib/server/member-orders';

const preferences = z.object({
  eventNews:z.boolean(),eventEnded:z.boolean(),payments:z.boolean(),tickets:z.boolean(),
  collectibles:z.boolean(),notificationSound:z.boolean(),localEventsOnly:z.boolean(),interestsOnly:z.boolean(),
}).partial().strict().refine((value)=>Object.keys(value).length>0);
const actions = z.discriminatedUnion('action',[
  z.object({action:z.literal('preferences'),value:preferences}),
  z.object({action:z.literal('read')}),
  z.object({action:z.literal('deactivate')}),
  z.object({action:z.literal('reactivate')}),
  z.object({action:z.literal('respond'),id:z.uuid(),status:z.enum(['accepted','rejected'])}),
  z.object({action:z.literal('view-ticket'),id:z.uuid(),ticketId:z.uuid().optional()}),
]);
const homeCity = (request:Request)=>new URL(request.url).searchParams.get('city')?.trim().slice(0,100) ?? '';

export function GET(request: Request) {
  return answer(async () => {
    const did = await authenticate(request);
    const view = new URL(request.url).searchParams.get('view');
    if (view === 'settings') return readMemberSettings(did);
    if (view === 'fulfillment') {
      await requireActiveMember(did);
      return {shipments:await promoterShipments(did)};
    }
    return memberActivity(did,homeCity(request));
  });
}

export function PATCH(request: Request) {
  return answer(async () => {
    const did = await authenticate(request);
    const input = actions.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Invalid activity update.',400);
    const settingsOnly = new URL(request.url).searchParams.get('view') === 'settings';
    if (input.data.action === 'respond') {
      await requireActiveMember(did);
      const result = await respondCollectible(did,input.data.id,input.data.status);
      if (result !== input.data.status) throw new RequestError('This offer already has a response.',409);
    } else if (input.data.action === 'view-ticket') {
      await requireActiveMember(did);
      await markTicketViewed(did,input.data.id,input.data.ticketId);
    } else {
      const settings = input.data.action === 'preferences'
        ? await saveMemberPreferences(did,input.data.value) : await changeMemberSettings(did,input.data);
      if (settingsOnly) return settings;
    }
    return memberActivity(did,homeCity(request));
  });
}
