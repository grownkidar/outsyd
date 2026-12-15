import type { Metadata } from 'next';
import { ticketId } from '@/lib/ticket-view';
import { ActivationManager } from './activation-manager';

export const metadata: Metadata = {title:'Ticket activation | Outsyd',robots:{index:false,follow:false}};

export default async function CheckInPage({searchParams}:{searchParams:Promise<{event?:string|string[]}>}) {
  const {event} = await searchParams;
  return <ActivationManager event={typeof event==='string' && ticketId.test(event) ? event : undefined}/>;
}
