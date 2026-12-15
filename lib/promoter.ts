import { z } from 'zod';
import { organizerSchema,type Organizer } from './organizer';

export const promoterProfileSchema = organizerSchema.extend({
  city:z.string().trim().min(1).max(100),
});
export const standardTicketTiers = ['Regular','VIP','VVIP','Table'] as const;
export const maxPromoterTicketTiers = 8;
export const maxTicketTierNameLength = 50;
export const isStandardTicketTier = (name:string)=>standardTicketTiers.some(tier=>tier===name);
const tier = z.object({
  name:z.string().trim().min(1,'Enter a ticket tier name.').max(maxTicketTierNameLength)
    .refine(name=>!/[\p{Cc}]/u.test(name),'Use a name without control characters.'),
  price_kobo:z.number().int().min(5000).max(200000000),
  capacity:z.number().int().min(1).max(100000),eth_wei:z.string().regex(/^[1-9]\d{0,29}$/).nullable(),active:z.boolean(),
});
const image = z.string().max(1500).refine(value=>{
  if (value==='/assets/hero.jpg') return true;
  try { const url = new URL(value); return url.protocol==='https:' && !url.username && !url.password; }
  catch { return false; }
},'Use a public HTTPS image URL.');
export const promoterEventSchema = z.object({
  id:z.uuid().optional(),title:z.string().trim().min(2).max(100),description:z.string().trim().min(10).max(8000),
  venue:z.string().trim().min(2).max(150),city:z.string().trim().min(1).max(100),category:z.string().trim().min(1).max(60),
  starts_at:z.iso.datetime(),ends_at:z.iso.datetime(),image_url:image,published:z.boolean(),max_tickets_per_user:z.number().int().min(1).max(10),
  max_tickets_per_transaction:z.number().int().min(1).max(10).optional(),ticket_transfers_allowed:z.boolean().optional(),
  ratings_enabled:z.boolean().optional(),countdown_enabled:z.boolean().optional(),
  promoter_featured:z.boolean(),ticket_types:z.array(tier).max(maxPromoterTicketTiers),
}).refine(value=>new Set(value.ticket_types.map(item=>item.name.toLowerCase())).size===value.ticket_types.length,'Use a different name for each ticket tier.')
  .refine(value=>value.max_tickets_per_transaction===undefined || value.max_tickets_per_transaction<=value.max_tickets_per_user,
    'The limit per transaction must be at or below the limit per customer.')
  .refine(value=>!value.ticket_types.some(item=>item.name==='Table') || value.category.toLowerCase()==='nightlife','Table tickets are available for nightlife events.');

export type PromoterEventInput = z.infer<typeof promoterEventSchema>;
export type PromoterEvent = Omit<PromoterEventInput,'id'|'ticket_types'|'max_tickets_per_transaction'> & {
  id:string;slug:string;is_test:boolean;promoter_verified_at:string|null;promoter_free_listing:boolean;
  max_tickets_per_transaction:number|null;
  ticket_types:(PromoterEventInput['ticket_types'][number]&{id:string})[];
};
export type PromoterProfileInput = z.infer<typeof promoterProfileSchema>;
export type PromoterProfile = {slug:string;name:string;city:string;bio:string;avatar:string|null};
export type PromoterMetrics = {event_id:string;sold:number;revenue:number;checked_in:number;tiers:{name:string;capacity:number;sold:number;revenue:number;distributed:number}[]};
export type PromoterDashboard = {profile:PromoterProfile|null;registrationDetails:Organizer|null;events:PromoterEvent[];metrics:PromoterMetrics[];total:number};
