import type { Metadata } from 'next';
import { hasHostedDatabase,localTestingEnabled } from '@/lib/server/mode';
import { ticketId,ticketPaymentReference,type TicketTab } from '@/lib/ticket-view';
import { TicketsPage } from './tickets-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {title:'My tickets | Outsyd'};

export default async function Page({searchParams}: {searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {tab,ticket,reference,transfer} = await searchParams;
  const paymentReference = typeof reference === 'string' && ticketPaymentReference.test(reference)
    ? reference : undefined;
  const selected: TicketTab = !paymentReference && (tab === 'collectibles' || tab === 'history') ? tab : 'tickets';
  const selectedTicket = !paymentReference && typeof ticket === 'string' && ticketId.test(ticket) ? ticket : undefined;
  const hosted = hasHostedDatabase();
  return <TicketsPage tab={selected} selectedTicket={selectedTicket} reference={paymentReference} transfer={transfer === '1' && Boolean(selectedTicket)}
    available={hosted || localTestingEnabled()} hosted={hosted}/>;
}
