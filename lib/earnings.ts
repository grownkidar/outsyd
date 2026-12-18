export type EarningsStatus = 'awaiting_settlement' | 'awaiting_processing_fee' | 'payment_review' | 'dispute_review' | 'refunded' | 'settled' | 'legacy_sale';

export type EarningsReport = {
  totals: {
    grossSalesKobo: string;
    commissionKobo: string;
    processingFeeKobo: string | null;
    unverifiedFeeCount: number;
    refundsKobo: string;
    unreconciledPaymentsKobo: string;
    netEarningsKobo: string | null;
    availableKobo: string;
    payoutsPendingKobo: string | null;
    paidOutKobo: string | null;
  };
  events: { id: string; title: string }[];
  transactions: {
    id: string;
    eventTitle: string;
    paidAt: string;
    quantity: number;
    grossSalesKobo: number;
    reviewKobo: number;
    commissionKobo: number;
    processingFeeKobo: number | null;
    refundsKobo: number;
    netEarningsKobo: number | null;
    status: EarningsStatus;
  }[];
  count: number;
  pageSize: number;
};

export type EarningsResponse = { available: true; report: EarningsReport; domain?:'test'|'live' } | { available: false };

const wholeNaira = new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0});
const fractionalNaira = new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',minimumFractionDigits:2,maximumFractionDigits:2});

// Report totals can exceed the precision of JavaScript numbers.
export function formatEarningsTotal(kobo:string) {
  const total = BigInt(kobo);
  const whole = total/100n;
  const remainder = total%100n;
  if (remainder===0n) return wholeNaira.format(whole);
  const fraction = (remainder<0n ? -remainder : remainder).toString().padStart(2,'0');
  return fractionalNaira.formatToParts(whole===0n && total<0n ? -0 : whole)
    .map(part=>part.type==='fraction' ? fraction : part.value).join('');
}
