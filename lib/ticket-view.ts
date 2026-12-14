export type TicketTab = 'tickets' | 'collectibles' | 'history';

export type TicketOrder = {
  id: string;
  payment_order_id?: string;
  quantity?: number;
  transfer_pending?: boolean;
  received_transfer?: {id:string;message:string|null;confirmed_at:string};
  sent_transfer?: {ticket_id:string;confirmed_at:string;tx_hash:string|null};
  method: 'card' | 'bank_transfer' | 'eth' | 'test' | 'grant';
  status: 'pending' | 'paid' | 'payment_review';
  expires_at: string;
  paid_at: string | null;
  checkout_url: string | null;
  wallet_address: string;
  ticket_types?: {name: string; events?: {title: string; starts_at: string; ends_at?: string | null; venue: string; city: string; image_url: string}};
  tickets: {chain_id: number; contract_address: string; token_id: string; mint_hash: string | null; minted_at: string | null} | null;
};

export function ticketMatches(order: TicketOrder, tab: TicketTab, now = Date.now()) {
  if (tab === 'history') return true;
  if (tab === 'collectibles' || order.sent_transfer) return false;
  const event = order.ticket_types?.events;
  const inHistory = order.status === 'payment_review'
    || (order.status === 'pending' && Date.parse(order.expires_at) <= now)
    || Boolean(event && Date.parse(event.ends_at ?? event.starts_at) <= now);
  return !inHistory;
}

export function ticketStatus(order: TicketOrder) {
  if (order.sent_transfer) return 'Transferred';
  if (order.transfer_pending) return 'Transfer pending';
  if (order.tickets?.minted_at) return 'Owned';
  if (order.status === 'payment_review') return 'Payment under review';
  if (order.status === 'paid') return 'NFT issuance pending';
  return Date.parse(order.expires_at) <= Date.now() ? 'Reservation ended' : 'Awaiting payment';
}

export const ticketId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
