import type { Metadata } from 'next';
import { hasHostedDatabase,localTestingEnabled } from '@/lib/server/mode';
import { ticketId, type TicketTab } from '@/lib/ticket-view';
import { TicketsPage } from './tickets-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {title:'My tickets | Outsyd'};

export default async function Page({searchParams}: {searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {tab,ticket,reference,transfer} = await searchParams;
  const selected: TicketTab = tab === 'collectibles' || tab === 'history' ? tab : 'tickets';
  const selectedTicket = typeof ticket === 'string' && ticketId.test(ticket) ? ticket : undefined;
  const paymentReference = typeof reference === 'string' && reference.startsWith('outsyd-') && ticketId.test(reference.slice(7))
    ? reference : undefined;
  const live = hasHostedDatabase();
  return <TicketsPage tab={selected} selectedTicket={selectedTicket} reference={paymentReference} transfer={transfer === '1' && Boolean(selectedTicket)}
    available={live || localTestingEnabled()} live={live}/>;
}
