export const payoutStatuses = ['pending','approved','processing','completed','failed','reversed','rejected','cancelled'] as const;
export type PayoutStatus = (typeof payoutStatuses)[number];
export const payoutStatusLabels:Record<PayoutStatus,string> = {
  pending:'Awaiting review',approved:'Approved for testing',processing:'Test transfer processing',
  completed:'Test transfer completed',failed:'Test transfer failed',reversed:'Test transfer reversed',
  rejected:'Rejected',cancelled:'Cancelled before sending',
};
export const livePayoutStatusLabels:Record<PayoutStatus,string> = {
  pending:'Awaiting review',approved:'Approved',processing:'Bank transfer processing',completed:'Paid',
  failed:'Bank transfer failed',reversed:'Bank transfer reversed',rejected:'Rejected',cancelled:'Cancelled before sending',
};

export type PayoutBank = {code:string;name:string};
export type PayoutDestination = {id:string;beneficiary:string;bank:string;lastFour:string;transferReady:boolean};
export type PayoutRequest = {
  id:string;status:PayoutStatus;amountKobo:number;createdAt:string;updatedAt:string|null;bank:string;lastFour:string;reference:string|null;
};
export type PayoutWorkspace = {
  domain?:'test'|'live'; identityReady?:boolean;
  availableKobo:string;reservedKobo:string;paidKobo:string;minimumKobo:number;feeKobo:number;transfersEnabled:boolean;
  destination:PayoutDestination|null;requests:PayoutRequest[];
};
export type PayoutReview = PayoutRequest & {
  beneficiary:string;reviewNote:string|null;isOwnRequest:boolean;canSend:boolean;providerStatus:string|null;
};
export const payoutAmountLimitKobo = 2_147_483_647;

export function payoutAmountKobo(value:string) {
  const amount = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!amount) return null;
  const kobo = Number(amount[1])*100+Number((amount[2] ?? '').padEnd(2,'0'));
  return kobo>0 && kobo<=payoutAmountLimitKobo ? kobo : null;
}
