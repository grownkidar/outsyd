import type { Notice } from './activity';
import { eventHref,type Event } from './catalog';
import { cityFeaturedEvents,locationKey } from './event-discovery';
import type { TicketOrder } from './ticket-view';

export function liveEventNotices(
  events:Event[],upcoming:Event[],orders:TicketOrder[],city:string,cityAlerts:boolean,ticketAlerts:boolean,test:boolean,now=Date.now(),
):Omit<Notice,'unread'>[] {
  const paidEvents = new Set(orders.flatMap(order=>{
    const event = order.ticket_types?.events;
    return ticketAlerts && event?.id && event.slug && order.status==='paid' && order.tickets && !order.tickets.revoked_at &&
      order.method!=='grant' && order.method!=='free' && order.method!=='test' && !order.sent_transfer && !order.transfer_pending ? [event.id] : [];
  }));
  const current = events.filter(event=>Boolean(event.is_test)===test && !event.preview_only &&
    Date.parse(event.starts_at)<=now && Date.parse(event.ends_at ?? '')>now);
  const candidates = [...events,...upcoming].filter(event=>Boolean(event.is_test)===test && !event.preview_only &&
    locationKey(event.city)===locationKey(city));
  return current.flatMap(event=>{
    const start = Date.parse(event.starts_at);
    const takeSnap = paidEvents.has(event.id);
    const featured = !takeSnap && cityAlerts && city.trim() && locationKey(event.city)===locationKey(city) &&
      cityFeaturedEvents(candidates.filter(candidate=>candidate.published_at && Date.parse(candidate.published_at)<=start),city,test,start-1)
        .some(candidate=>candidate.id===event.id);
    if (!takeSnap && !featured) return [];
    return [{
      id:'live-event:'+event.id,kind:'event' as const,title:event.title+' is happening live'+(takeSnap ? ', take a snap' : ''),
      detail:'',date:event.starts_at,href:eventHref(event.slug),takeSnap,
    }];
  });
}
