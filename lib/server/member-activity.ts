import 'server-only';
import { emptyActivity,type Activity,type Notice } from '@/lib/activity';
import { eventHref } from '@/lib/catalog';
import { liveEventNotices } from '@/lib/live-event-notices';
import { canFulfillCollectibles,memberCollectibles,promoterCollectibleNotices } from './collectibles';
import { memberOrders } from './member-orders';
import { readMemberSettings } from './member-settings';
import { getProfile } from './profiles';
import { ongoingEvents,storefrontCatalog } from './storefront-catalog';
import { db } from './db';
import { hasHostedDatabase } from './mode';
import { proDomain } from './pro-billing';

export async function memberActivity(did:string,homeCity='',channel:'in-app'|'push'='in-app'):Promise<Activity> {
  const {preferences,readThrough,deactivated} = await readMemberSettings(did);
  if (deactivated) return {...emptyActivity,preferences,deactivated};
  const push = channel==='push';
  const domain = proDomain();
  const [orders,offers,canFulfill,eventCatalog,profile,proNotices,currentEvents,collectibleNotices] = await Promise.all([
    !push || preferences.tickets || preferences.eventEnded ? memberOrders(did,{includePaymentReviews:!push && preferences.payments}) : [],
    push ? [] : memberCollectibles(did),push ? false : canFulfillCollectibles(did),
    preferences.eventNews ? storefrontCatalog() : Promise.resolve(null),
    preferences.eventNews && (!homeCity || preferences.localEventsOnly || preferences.interestsOnly)
      ? getProfile(did,{includeAvatar:false}) : Promise.resolve(null),
    !push && hasHostedDatabase() ? db().rpc('outsyd_pro_notices',{p_did:did,p_domain:domain}) : null,
    preferences.eventNews || preferences.tickets ? ongoingEvents() : [],
    preferences.collectibles ? promoterCollectibleNotices(did) : [],
  ]);
  const notices = new Map<string,Notice>();
  const now = Date.now();
  const since = now - 60 * 86400000;
  function add(notice:Omit<Notice,'unread'>) {
    const timestamp = Date.parse(notice.date);
    if (!Number.isFinite(timestamp) || timestamp < since || timestamp > now) return;
    notices.set(notice.id,{...notice,unread:!readThrough || timestamp > Date.parse(readThrough)});
  }
  for (const notice of proNotices?.data ?? []) {
    if (!notice.id.startsWith('pro-payment:') || preferences.payments) {
      add({...notice,kind:notice.id.startsWith('pro-payment:') ? 'payment' : 'ticket',href:'/promoters'});
    }
  }
  for (const notice of collectibleNotices) add(notice);

  for (const item of eventCatalog?.events ?? []) {
    if (!item.published_at) continue;
    if (push && (item.preview_only || Boolean(item.is_test)!==(domain==='test'))) continue;
    const localCity = push ? homeCity || profile?.city : profile?.city;
    if (preferences.localEventsOnly && item.city.trim().toLowerCase() !== localCity?.trim().toLowerCase()) continue;
    if (preferences.interestsOnly && !profile?.interests.includes(item.category)) continue;
    add({id:'event:'+item.id,kind:'event',title:'New event',detail:item.title,date:item.published_at,href:eventHref(item.slug)});
  }
  for (const notice of liveEventNotices(currentEvents,eventCatalog?.events ?? [],orders,homeCity || profile?.city || '',
    preferences.eventNews && eventCatalog?.unavailable===false,preferences.tickets,domain==='test',now)) add(notice);

  for (const order of orders) {
    const event = order.ticket_types?.events;
    if (push && !event?.slug) continue;
    const eventTitle = event?.title ?? 'Your Outsyd event';
    const href = '/tickets?'+(order.sent_transfer ? 'tab=history&' : '')+'ticket='+order.id;
    if (!push && preferences.payments && order.paid_at && order.method !== 'grant' && order.method !== 'free') {
      const title = order.status === 'payment_review' ? 'Payment under review' : 'Payment confirmed';
      const paymentHref = order.status === 'payment_review' ? '/tickets?reference=outsyd-'+order.id : href;
      add({id:'payment:'+(order.payment_order_id ?? order.id),kind:'payment',title,detail:eventTitle,date:order.paid_at,href:paymentHref});
    }
    if (preferences.tickets && order.received_transfer) {
      const {id,message,confirmed_at} = order.received_transfer;
      add({id:'transfer:'+id,kind:'ticket',title:'Ticket received',detail:!push && message ? eventTitle+' · '+message : eventTitle,date:confirmed_at,href});
    } else if (preferences.tickets && order.tickets?.minted_at && !order.tickets.revoked_at && !order.sent_transfer) {
      add({id:'ticket:'+order.id,kind:'ticket',title:'Your ticket is ready',detail:eventTitle,date:order.tickets.minted_at,href});
    }
    if (preferences.eventEnded && order.status === 'paid' && event?.ends_at) {
      add({id:'ended:'+event.title+':'+event.starts_at,kind:'ended',title:'Event ended',detail:event.title,date:event.ends_at,href:'/tickets?tab=history'});
    }
  }
  if (preferences.collectibles) for (const offer of offers) {
    const responded = offer.status !== 'pending';
    add({id:(responded ? 'collectible-response:' : 'collectible:')+offer.id,kind:'collectible',
      title:offer.status==='accepted' ? 'You accepted a collectible' : responded ? 'Collectible declined' : 'Collectible offer',
      detail:offer.item_name+' · '+offer.event_title,date:offer.responded_at ?? offer.offered_at,href:'/tickets?tab=collectibles#offer-'+offer.id});
  }

  const notifications = [...notices.values()].sort((a,b) => Date.parse(b.date) - Date.parse(a.date)).slice(0,100);
  return {preferences,deactivated,offers,canFulfill,notifications,
    unread:notifications.filter((notice) => notice.unread).length,
    unseenTickets:orders.filter(order=>order.unseen_receipt).length,
    pending:offers.filter((offer) => offer.status === 'pending').length};
}
