import type { Organizer,OrganizerStatus,ProBadgeState } from './organizer';

export type BillingCycle = 'monthly' | 'annually';

export const proPlans = [
  {
    id:'basic',name:'Basic',monthlyKobo:500000,audience:'For emerging event promoters',
    headline:'Create events. Sell tickets. Manage everything.',
    benefits:[
      'Up to five upcoming published events',
      'Public promoter profile with a separate photo and event history',
      'Set prices and capacity for standard ticket tiers',
      'Schedule naira price increases or sales deadlines for ticket tiers',
      'Set a limit per customer across all purchases, with one ticket per transaction',
      'Enable ratings from verified ticket buyers',
      'Secure ticket sales and payments',
      'Digital tickets and QR check-in',
      'Basic sales and attendance tracking',
      'Shareable event links',
      'Standard promoter support',
    ],
  },
  {
    id:'premium',name:'Premium',monthlyKobo:1000000,audience:'For professional and growing promoters',
    headline:'Reach more people. Manage larger events.',
    benefits:[
      'Everything in Basic',
      'Unlimited event listings',
      'Name, price and manage up to eight ticket tiers per event',
      'Set a separate limit per transaction and control whether tickets can be transferred',
      'Countdown to the start on event pages and purchased tickets',
      'Share a private venue on purchased tickets for events with an undisclosed location',
      'Bulk ticket distribution for guests and teams',
      'Advanced sales and revenue analytics',
      'Submit eligible events for Featured Events',
      'Discount codes and promotional campaigns',
      'Team access and check-in management',
      'Attendee data export',
      'Priority promoter support',
    ],
  },
] as const;

export const proPrice = (monthlyKobo:number,cycle:BillingCycle) => monthlyKobo * (cycle === 'annually' ? 12 : 1);
export type ProPlan = (typeof proPlans)[number]['id'];
export const freeTicketLimitKobo = 200000;
export const freeProPlan = {
  id:'free',name:'Free',monthlyKobo:0,audience:'For promoters getting started',
  headline:'Create and publish events.',
  benefits:['Create, save and publish events','Standard ticket tiers with prices up to ₦2,000 per ticket','One ticket per buyer per event'],
} as const;
export type ProAccess = {plan:ProPlan;source:'paystack';cycle:BillingCycle;paidUntil:string;status:string|null}
  | {plan:ProPlan;source:'grant';paidUntil:string} | {plan:'free'} | null;
export type ProBilling = {
  access:ProAccess;
  pending:{plan:ProPlan;cycle:BillingCycle;reference:string}|null;
  available:Record<ProPlan,Record<BillingCycle,boolean>>;
  checkoutBlock:'billing_configuration'|'account_email_check'|null;
  domain:'live'|'test';
  renewing:boolean;
  disclosureAccepted:boolean|null;
  registration:{available:boolean;state:OrganizerStatus;details:Organizer|null;note?:string|null};
  badge:ProBadgeState|null;
  administrator?:boolean;
  payoutPreview?:boolean;
  financeReviewer?:boolean;
  history:{reference:string;amount:number;paid_at:string;reversed_at:string|null}[];
  verification?:{mode:string;phase:string;deadline:string|null;status:string|null};
};
export const proReferencePrefix = 'outsyd-pro-';
