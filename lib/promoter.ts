import { z } from 'zod';

export const promoterProfileSchema = z.object({
  name:z.string().trim().min(2).max(100),city:z.string().trim().min(1).max(100),bio:z.string().trim().max(500),
});
const tier = z.object({
  name:z.enum(['Regular','VIP','VVIP','Table']),price_kobo:z.number().int().min(5000).max(200000000),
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
  promoter_featured:z.boolean(),ticket_types:z.array(tier).max(4),
}).refine(value=>new Set(value.ticket_types.map(item=>item.name)).size===value.ticket_types.length,'Use each ticket tier once.')
  .refine(value=>!value.ticket_types.some(item=>item.name==='Table') || value.category.toLowerCase()==='nightlife','Table tickets are available for nightlife events.');

export type PromoterEventInput = z.infer<typeof promoterEventSchema>;
export type PromoterEvent = Omit<PromoterEventInput,'id'|'ticket_types'> & {
  id:string;slug:string;is_test:boolean;promoter_verified_at:string|null;promoter_free_listing:boolean;
  ticket_types:(PromoterEventInput['ticket_types'][number]&{id:string})[];
};
export type PromoterProfile = z.infer<typeof promoterProfileSchema> & {slug:string;verification_requested_at:string|null;verified_at:string|null};
export type PromoterMetrics = {event_id:string;sold:number;revenue:number;checked_in:number;tiers:{name:string;capacity:number;sold:number;revenue:number;distributed:number}[]};
export type PromoterDashboard = {profile:PromoterProfile|null;events:PromoterEvent[];metrics:PromoterMetrics[];total:number};
