import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase } from '@/lib/server/mode';
import { proDomain } from '@/lib/server/pro-billing';
import { readJson } from '@/lib/server/request-body';
import { pushConfig,pushEndpoint,pushSubscription } from '@/lib/server/web-push';

export function GET(request:Request) {
  return answer(async()=>{
    await authenticate(request);
    return {publicKey:pushConfig()?.vapidDetails.publicKey ?? null};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    if (!pushConfig()) throw new RequestError('Device notifications are unavailable.',503);
    await requireActiveMember(did);
    const input = pushSubscription.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('This browser could not register for device notifications.',400);
    const {endpoint,keys,city} = input.data;
    const {data,error} = await db().rpc('outsyd_bind_web_push',{
      p_domain:proDomain(),p_did:did,p_endpoint:endpoint,p_p256dh:keys.p256dh,p_auth:keys.auth,p_city:city ?? null,
    });
    if (error) throw error;
    if (!data) throw new RequestError('This device subscription is already linked to another account or workspace.',409);
    return {enabled:true};
  });
}

export function DELETE(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    const input = z.object({endpoint:pushEndpoint}).safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Invalid device subscription.',400);
    if (hasHostedDatabase()) {
      const {error} = await db().from('web_push_subscriptions').delete()
        .eq('domain',proDomain()).eq('privy_did',did).eq('endpoint',input.data.endpoint);
      if (error) throw error;
    }
    return {enabled:false};
  });
}
