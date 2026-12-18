import { ticketId,type TicketOrder } from './ticket-view';
import { appHomePath,browserLandingPath } from './browser-landing';

export type Tier = {
  id: string;
  name: string;
  price_kobo: number;
  eth_wei: string | null;
  sales_cutoff_at?: string | null;
  late_price_kobo?: number | null;
};

export const collections = [
  ['detty-december','Detty December'], ['top-picks','Top Picks'], ['popular','Popular'],
  ['rave','Rave'], ['recommended','Recommended'], ['tech-junkie','Tech Junkie'], ['workout','Workout'],
] as const;
export type Collection = typeof collections[number][0];
export type CheckoutAvailability = {card:boolean;eth:boolean;liveCard:boolean;free?:boolean;livePaystackOnSepolia?:boolean};
export const eventSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const promoterSlugPattern = /^[a-z0-9_]{3,24}$/;

export type DiscoverFilters = {q?:string;city?:string;category?:string;collection?:string};

export function discoverHref(filters:DiscoverFilters = {}) {
  const query = new URLSearchParams({tab:'discover'});
  for (const key of ['q','city','category','collection'] as const) {
    const raw = filters[key];
    const value = (key === 'q' ? raw : raw?.trim())?.slice(0,100);
    if (value) query.set(key,value);
  }
  return appHomePath+'?'+query.toString();
}

export function eventBackHref(from?:string) {
  if (from === appHomePath || from === browserLandingPath) return appHomePath;
  if (from === '/tickets' || from?.startsWith('/tickets?')) {
    const source = new URLSearchParams(from.split('?')[1]);
    const query = new URLSearchParams();
    const tab = source.get('tab');
    const ticket = source.get('ticket');
    if (tab === 'history' || tab === 'collectibles') query.set('tab',tab);
    if (ticket && ticketId.test(ticket)) query.set('ticket',ticket);
    return '/tickets'+(query.size ? '?'+query : '');
  }
  const discoverPath = [appHomePath,browserLandingPath].find(path=>from?.startsWith(path+'?'));
  const query = new URLSearchParams(discoverPath ? from?.slice(discoverPath.length+1) : '');
  return discoverHref({q:query.get('q') ?? undefined,city:query.get('city') ?? undefined,
    category:query.get('category') ?? undefined,collection:query.get('collection') ?? undefined});
}

export function eventHref(slug:string,tier?:string,quantity=1,from?:string) {
  const query = new URLSearchParams();
  if (tier) query.set('tier',tier);
  if (quantity > 1) query.set('quantity',String(quantity));
  if (from) query.set('from',eventBackHref(from));
  return '/events/'+encodeURIComponent(slug)+(query.size ? '?'+query.toString() : '');
}

export function promoterProfileHref(slug:string,from:string) {
  return '/p/'+encodeURIComponent(slug)+'?'+new URLSearchParams({from}).toString();
}

export function isUndisclosedLocation(value:string) {
  return value.trim().toLowerCase()==='undisclosed';
}

export function eventLocationLabel(venue:string,city:string) {
  if (isUndisclosedLocation(city)) return 'Undisclosed';
  return [venue,city].filter(Boolean).join(', ');
}

export function ticketLocationLabel(order:TicketOrder) {
  const event = order.ticket_types?.events;
  if (!event) return '';
  if (order.private_venue) return isUndisclosedLocation(event.city) ? order.private_venue : eventLocationLabel(order.private_venue,event.city);
  return eventLocationLabel(event.venue,event.city);
}

export type Event = {
  id: string;
  slug: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at?: string | null;
  published_at?: string | null;
  venue: string;
  city: string;
  category: string;
  image_url: string;
  featured: boolean;
  featurePriority?: number;
  hasAvailableTickets?: boolean;
  sandbox?: boolean;
  is_test?: boolean;
  preview_only?: boolean;
  max_tickets_per_user?: number;
  max_tickets_per_transaction?: number | null;
  ticket_transfers_allowed?: boolean;
  ratings_enabled?: boolean;
  countdown_enabled?: boolean;
  communityRating?: number | null;
  ratingCount?: number;
  promoter_free_listing?: boolean;
  collections?: Collection[];
  promoter?: {slug:string;name:string;badge:import('./organizer').ProBadgeState|null;premium:boolean;avatar:string|null};
  ticket_types: Tier[];
};

const sample = [
  ["lagos-after-dark","Lagos After Dark","Nightlife","Victoria Island","Lagos","2027-01-30T20:00:00+01:00","hero",20000,"A late-night celebration of the sounds shaping Lagos, with DJ sets, live percussion and a dance floor made for staying out."],
  ["the-good-vibes-fest","The Good Vibes Fest","Music","Muri Okunola Park","Lagos","2027-02-06T16:00:00+01:00","music",15000,"Live sets, local food and new sounds in the park."],
  ["art-after-hours","Art After Hours","Culture","Nike Art Gallery","Lagos","2027-02-12T18:00:00+01:00","culture",10000,"An evening of contemporary art and conversations with participating artists."],
  ["the-friday-social","The Friday Social","Nightlife","Wuse II","Abuja","2027-02-19T21:00:00+01:00","nightlife",12000,"A Friday-night gathering with guest DJs and a different side of the city."],
] as const;

export const demoEvents: Event[] = sample.map(([slug,title,category,venue,city,starts_at,image,price,description],index) => ({
  id: slug, slug, title, description, category, venue, city, starts_at, image_url: '/assets/'+image+'.jpg',
  featured: index === 0, ticket_types: [{ id: slug, name: 'Regular', price_kobo: price * 100, eth_wei: '1000000000000000' }],
}));

export const money = (kobo: number) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: kobo % 100 === 0 ? 0 : 2,
}).format(kobo / 100);

export const ticketPrice = (kobo:number) => kobo===0 ? 'Free' : money(kobo);

export function eventDate(date: string, long = false) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric',
    ...(long ? { year: 'numeric', hour: 'numeric', minute: '2-digit' } : {}),
    timeZone: 'Africa/Lagos',
  }).format(new Date(date));
}
