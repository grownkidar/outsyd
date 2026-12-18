import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ticketId } from '@/lib/ticket-view';
import { paystackTestMode } from '@/lib/server/mode';
import { MobileScanner } from './mobile-scanner';

export const metadata: Metadata = {title:'Ticket scanner | Outsyd',robots:{index:false,follow:false}};

export default async function ScanPage({params}:{params:Promise<{link:string}>}) {
  const {link} = await params;
  if (!ticketId.test(link)) notFound();
  return <MobileScanner key={link} link={link} beta={paystackTestMode()}/>;
}
