import 'server-only';
import { createECDH,createHash,timingSafeEqual } from 'node:crypto';
import webPush from 'web-push';
import { z } from 'zod';
import { db } from './db';
import { memberActivity } from './member-activity';
import { hasHostedDatabase } from './mode';
import { proDomain } from './pro-billing';

const key = (value:string,bytes:number) => {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const decoded = Buffer.from(value,'base64url');
  return decoded.length===bytes && decoded.toString('base64url')===value ? decoded : null;
};

export function pushConfig() {
  const publicKey = process.env.OUTSYD_WEB_PUSH_PUBLIC_KEY?.trim() ?? '';
  const privateKey = process.env.OUTSYD_WEB_PUSH_PRIVATE_KEY?.trim() ?? '';
  const cronSecret = process.env.OUTSYD_WEB_PUSH_CRON_SECRET?.trim() ?? '';
  const secretKey = key(privateKey,32);
  if (!hasHostedDatabase() || !/^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY?.trim() ?? '') || cronSecret.length<32 || !secretKey) return null;
  try {
    const curve = createECDH('prime256v1');
    curve.setPrivateKey(secretKey);
    if (curve.getPublicKey().toString('base64url')!==publicKey) return null;
  } catch { return null; }
  return {cronSecret,vapidDetails:{subject:'mailto:go.outsyd@gmail.com',publicKey,privateKey}};
}

export function authorizedPushWorker(header:string|null,secret:string) {
  const digest = (value:string)=>createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(header ?? ''),digest('Bearer '+secret));
}

// Browser endpoints are capability URLs. Reject unrecognized hosts before any outbound request.
export const pushEndpoint = z.string().max(2048).refine(value=>{
  const url = URL.parse(value);
  if (!url || url.protocol!=='https:' || url.username || url.password || url.port || url.hash || url.href!==value) return false;
  const host = url.hostname;
  return host==='fcm.googleapis.com' || host==='updates.push.services.mozilla.com' ||
    host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
});

export const pushSubscription = z.object({
  endpoint:pushEndpoint,
  keys:z.object({p256dh:z.string().max(90).refine(value=>key(value,65)?.[0]===4),auth:z.string().max(24).refine(value=>Boolean(key(value,16)))}),
  city:z.string().trim().min(1).max(100).optional(),
});

type Subscription = {id:string;privy_did:string;endpoint:string;p256dh:string;auth:string;home_city:string|null;subscribed_at:string};

export async function deliverWebPush(config:NonNullable<ReturnType<typeof pushConfig>>) {
  const database = db();
  const domain = proDomain();
  const {data,error} = await database.rpc('outsyd_claim_web_push',{p_domain:domain,p_limit:16});
  if (error) throw error;
  const now = Date.now();
  const day = 86400000;
  const activity = new Map<string,ReturnType<typeof memberActivity>>();
  const results = await Promise.allSettled((data as Subscription[]).map(async sub=>{
    if (!pushEndpoint.safeParse(sub.endpoint).success) return 0;
    const group = JSON.stringify([sub.privy_did,sub.home_city]);
    let feed = activity.get(group);
    if (!feed) {
      feed = memberActivity(sub.privy_did,sub.home_city ?? '','push');
      activity.set(group,feed);
    }
    const {notifications,preferences} = await feed;
    const since = Math.max(Date.parse(sub.subscribed_at),now-day);
    const recent = notifications.filter(notice=>Date.parse(notice.date)>since);
    if (!recent.length) return 0;
    const {data:previous,error:previousError} = await database.from('web_push_deliveries').select('notice_id')
      .eq('subscription_id',sub.id).in('notice_id',recent.map(notice=>notice.id));
    if (previousError) throw previousError;
    const sent = new Set(previous.map(row=>row.notice_id));
    const pending = recent.filter(notice=>!sent.has(notice.id)).slice(0,3);
    const deliveries = await Promise.all(pending.map(async notice=>{
      // The foreign key prevents a claim if the device has unsubscribed since the batch began.
      const {data:claim,error:claimError} = await database.from('web_push_deliveries')
        .upsert({subscription_id:sub.id,notice_id:notice.id},{onConflict:'subscription_id,notice_id',ignoreDuplicates:true})
        .select('notice_id').maybeSingle();
      if (claimError?.code==='23503') return false;
      if (claimError) throw claimError;
      if (!claim) return false;
      try {
        const payload = JSON.stringify({id:notice.id,title:notice.title.slice(0,160),body:notice.detail.slice(0,200),
          href:notice.takeSnap ? '/notifications' : notice.href,silent:!preferences.notificationSound});
        await webPush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},payload,{
          vapidDetails:config.vapidDetails,timeout:4500,TTL:notice.id.startsWith('live-event:') ? 60 : 3600,
          topic:createHash('sha256').update(notice.id).digest('base64url').slice(0,32),
        });
        return true;
      } catch (cause) {
        const status = (cause as {statusCode?:number}).statusCode;
        if (status===404 || status===410) {
          const {error:removeError} = await database.from('web_push_subscriptions').delete().eq('id',sub.id);
          if (removeError) throw removeError;
          return false;
        }
        const {error:retryError} = await database.from('web_push_deliveries').delete().eq('subscription_id',sub.id).eq('notice_id',notice.id);
        if (retryError) throw retryError;
        // Push library failures can contain the endpoint. Report only the status category.
        throw new Error(`Push provider delivery failed (${status ?? 'unreachable'}).`);
      }
    }));
    return deliveries.filter(Boolean).length;
  }));
  const failures = results.filter(result=>result.status==='rejected').length;
  if (failures) console.error('Outsyd device push delivery failed for %d subscriptions.',failures);
  // The delivery window is one day. Keep an extra day of deduplication history.
  const {error:cleanupError} = await database.from('web_push_deliveries').delete().lt('created_at',new Date(now-2*day).toISOString());
  if (cleanupError) console.error('Outsyd device push delivery history cleanup failed.');
  return {checked:results.length,sent:results.reduce((total,result)=>total+(result.status==='fulfilled' ? result.value : 0),0),failures};
}
