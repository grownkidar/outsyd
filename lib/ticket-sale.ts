type ScheduledTier = {
  price_kobo:number;
  sales_cutoff_at?:string|null;
  late_price_kobo?:number|null;
};

export function ticketTierAt<T extends ScheduledTier>(tier:T,now:number):T|null {
  if (!tier.sales_cutoff_at || !(Date.parse(tier.sales_cutoff_at)<=now)) return tier;
  if (tier.late_price_kobo==null) return null;
  return {...tier,price_kobo:tier.late_price_kobo};
}
