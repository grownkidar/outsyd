export type TicketTab = 'tickets' | 'collectibles' | 'history';
export type TicketActivation = {activated_at:string;already_activated:boolean;event_title:string;ticket_tier:string};
export type EventActivationReport = {
  title:string; link:string|null; total:number; pageSize:number;
  records:{ticketId:string;tier:string;activatedAt:string;attendee:string|null;activatedBy:string|null}[];
};
export const scannerPath = '/scan/';

export type TicketOrder = {
  id: string;
  payment_order_id?: string;
  quantity?: number;
  transfer_pending?: boolean;
  activated_at?: string | null;
  received_transfer?: {id:string;message:string|null;confirmed_at:string};
  sent_transfer?: {ticket_id:string;confirmed_at:string;tx_hash:string|null};
  unseen_receipt?: string;
  private_venue?: string;
  method: 'card' | 'bank_transfer' | 'eth' | 'test' | 'grant';
  status: 'pending' | 'paid' | 'payment_review';
  expires_at: string;
  paid_at: string | null;
  checkout_url: string | null;
  wallet_address: string;
  ticket_types?: {name: string; events?: {id?: string; slug?: string; title: string; starts_at: string; ends_at?: string | null; venue: string; city: string; image_url: string;
    ticket_transfers_allowed?: boolean; countdown_enabled?: boolean}};
  tickets: {chain_id: number; contract_address: string; token_id: string; mint_hash: string | null; minted_at: string | null} | null;
};

export type TicketHistoryCursor = {at:string;id:string};
export type TicketHistoryPage = {orders:TicketOrder[];nextCursor:string|null};

export function ticketCountdownStart(order: TicketOrder) {
  const event = order.ticket_types?.events;
  if (event?.countdown_enabled && order.status === 'paid' && order.tickets && !order.sent_transfer && !order.activated_at &&
    order.method !== 'grant' && order.method !== 'test') return event.starts_at;
}

export function ticketMatches(order: TicketOrder, tab: TicketTab, now = Date.now()) {
  if (tab === 'history') return true;
  if (tab === 'collectibles' || order.sent_transfer) return false;
  const event = order.ticket_types?.events;
  const inHistory = order.status === 'payment_review'
    || (order.status === 'pending' && Date.parse(order.expires_at) <= now)
    || Boolean(event && Date.parse(event.ends_at ?? event.starts_at) <= now);
  return !inHistory;
}

export function receivedTicketId(order: TicketOrder, now = Date.now()) {
  if (order.status !== 'paid' || !order.tickets?.minted_at || order.activated_at || !ticketMatches(order,'tickets',now)) return;
  return order.received_transfer?.id ?? (order.method === 'grant' ? order.id : undefined);
}

export function ticketStatus(order: TicketOrder) {
  if (order.sent_transfer) return 'Transferred';
  if (order.activated_at) return 'Activated';
  if (order.transfer_pending) return 'Transfer pending';
  if (order.tickets?.minted_at) return 'Owned';
  if (order.status === 'payment_review') return 'Payment under review';
  if (order.status === 'paid') return 'NFT issuance pending';
  return Date.parse(order.expires_at) <= Date.now() ? 'Reservation ended' : 'Awaiting payment';
}

const ticketIdPart = '[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}';
export const ticketId = new RegExp(`^${ticketIdPart}$`,'i');
export const ticketPaymentReference = new RegExp(`^outsyd-${ticketIdPart}$`,'i');
