import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft,Mail } from 'lucide-react';

export const metadata: Metadata = {title:'Contact Support | Outsyd'};
export const dynamic = 'force-dynamic';

export default async function ContactSupportPage({searchParams}:{searchParams:Promise<{from?:string;topic?:string}>}) {
  const {from,topic} = await searchParams;
  const profile = from === 'profile';
  const promoter = topic==='basic-promoter' || topic==='premium-priority';
  const subject = topic==='premium-priority' ? 'Outsyd Pro Premium support' : promoter ? 'Outsyd Pro Basic support' : 'Outsyd support';
  const backHref = promoter ? '/promoters' : profile ? '/profile' : '/';
  const backLabel = promoter ? 'Promoter workspace' : profile ? 'Profile' : 'Home';
  const email = process.env.OUTSYD_SUPPORT_EMAIL?.trim();
  const emailLink = email && /^[^\s@?:/]+@[^\s@?:/]+\.[^\s@?:/]+$/.test(email) ? 'mailto:'+email+'?subject='+encodeURIComponent(subject) : undefined;
  return <main className="wrap support-page stack">
    <Link className="plain support-back" href={backHref}><ArrowLeft size={18} aria-hidden="true"/> {backLabel}</Link>
    <h1>Contact Support</h1>
    <section className="profile-panel stack">
      {emailLink ? <><p>Include the event name and your order reference when asking about a ticket or payment.</p>
        <a className="button primary support-back" href={emailLink}><Mail size={18} aria-hidden="true"/> Email support</a></>
      : <p>Direct support is pending setup. The docs cover tickets, payments, and account settings.</p>}
      <Link className="plain" href={profile ? '/docs?from=profile' : '/docs'}>Read the docs</Link>
    </section>
  </main>;
}
