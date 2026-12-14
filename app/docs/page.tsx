import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {title:'Docs | Outsyd'};

export default async function DocsPage({searchParams}:{searchParams:Promise<{from?:string}>}) {
  const {from} = await searchParams;
  const profile = from === 'profile';
  return <main className="wrap support-page stack">
    <Link className="plain support-back" href={profile ? '/profile' : '/'}><ArrowLeft size={18} aria-hidden="true"/> {profile ? 'Profile' : 'Home'}</Link>
    <h1>Docs</h1>
    <section className="profile-panel stack"><h2>Find events and get tickets</h2>
      <p>Browse by city or category in Discover. Open an event, choose a ticket type and payment method, then select Get ticket. Your ticket appears in My Ticket after payment and NFT issuance are confirmed.</p>
      <Link className="plain" href="/?tab=discover">Discover events</Link>
    </section>
    <section className="profile-panel stack"><h2>Manage your tickets</h2>
      <p>Open My Ticket for your event details. Show the ticket QR when the promoter is ready to check you in. Eligible tickets can be sent to an Outsyd username or an Ethereum wallet before the event starts.</p>
      <Link className="plain" href="/tickets">My Ticket</Link>
    </section>
    <section className="profile-panel stack"><h2>Promote an event</h2>
      <p>Subscribe to Outsyd Pro and set up your public promoter profile. You can then publish events, sell tickets and check in attendees. Premium adds group purchasing, staff access and sales tools.</p>
      <Link className="plain" href="/promoters">Outsyd Pro</Link>
    </section>
    <section className="profile-panel stack"><h2>Update your account</h2>
      <p>In Profile, you can edit your details, upload a photo, and add a verified email or Ethereum wallet. Appearance and notification preferences are in Settings.</p>
      <Link className="plain" href={profile ? '/contact-support?from=profile' : '/contact-support'}>Contact Support</Link>
    </section>
  </main>;
}
