import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase } from '@/lib/server/mode';
import { proDomain } from '@/lib/server/pro-billing';
import { readJson } from '@/lib/server/request-body';
import { pushConfig,pushEndpoint,pushSubscription } from '@/lib/server/web-push';

const subscriptionChange = pushSubscription.extend({enable:z.literal(true).optional()});
const removal = z.union([z.object({id:z.uuid()}).strict(),z.object({endpoint:pushEndpoint}).strict()]);

function deviceLabel(agent:string) {
  const browser = /Edg/i.test(agent) ? 'Edge' : /SamsungBrowser/i.test(agent) ? 'Samsung Internet'
    : /Firefox|FxiOS/i.test(agent) ? 'Firefox' : /Chrome|CriOS/i.test(agent) ? 'Chrome' : /Safari/i.test(agent) ? 'Safari' : 'Browser';
  const platform = /iPhone/i.test(agent) ? 'iPhone' : /iPad/i.test(agent) ? 'iPad' : /Android/i.test(agent) ? 'Android'
    : /Windows/i.test(agent) ? 'Windows' : /Macintosh/i.test(agent) ? 'Mac' : /Linux/i.test(agent) ? 'Linux' : null;
  return platform ? `${browser} on ${platform}` : browser;
}

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    if (new URL(request.url).searchParams.get('view')==='devices') {
      if (!hasHostedDatabase()) return {devices:[]};
      const {data,error} = await db().from('web_push_subscriptions').select('id,device_label,last_seen_at,subscribed_at')
        .eq('domain',proDomain()).eq('privy_did',did)
        .order('last_seen_at',{ascending:false,nullsFirst:false}).order('subscribed_at',{ascending:false});
      if (error) throw error;
      return {devices:data.map(row=>({id:row.id,label:row.device_label ?? 'Browser or device',lastSeen:row.last_seen_at ?? row.subscribed_at}))};
    }
    return {publicKey:pushConfig()?.vapidDetails.publicKey ?? null};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    if (!pushConfig()) throw new RequestError('Device notifications are unavailable.',503);
    await requireActiveMember(did);
    const input = subscriptionChange.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('This browser could not register for device notifications.',400);
    const {endpoint,keys,city,enable} = input.data;
    const {data,error} = await db().rpc('outsyd_sync_notification_device',{
      p_domain:proDomain(),p_did:did,p_endpoint:endpoint,p_p256dh:keys.p256dh,p_auth:keys.auth,p_city:city ?? null,
      p_label:deviceLabel(request.headers.get('user-agent') ?? ''),p_enable:enable===true,
    });
    if (error?.code==='PT409') throw new RequestError(error.message,409);
    if (error) throw error;
    if (!data && enable) throw new RequestError('This device subscription is already linked to another account or workspace.',409);
    return {enabled:Boolean(data),id:data as string|null};
  });
}

export function DELETE(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    const input = removal.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Invalid device subscription.',400);
    if (hasHostedDatabase()) {
      const query = db().from('web_push_subscriptions').delete().eq('domain',proDomain()).eq('privy_did',did);
      const {error} = await ('id' in input.data ? query.eq('id',input.data.id) : query.eq('endpoint',input.data.endpoint));
      if (error) throw error;
    }
    return {enabled:false};
  });
}
