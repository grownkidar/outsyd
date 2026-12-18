import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft,Mail } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import { supportEmailHref } from '@/lib/help';
import { DocsBrowserLink } from '../docs-browser';

export const metadata: Metadata = {title:'Contact Support | Outsyd'};
export const dynamic = 'force-dynamic';

export default async function ContactSupportPage({searchParams}:{searchParams:Promise<{from?:string;topic?:string}>}) {
  const {from,topic} = await searchParams;
  const profile = from === 'profile';
  const promoter = topic==='basic-promoter' || topic==='premium-priority';
  const subject = topic==='premium-priority' ? 'Outsyd Pro Premium support' : promoter ? 'Outsyd Pro Basic support' : 'Outsyd support';
  const backHref = promoter ? '/promoters' : profile ? '/profile' : appHomePath;
  const backLabel = promoter ? 'Promoter workspace' : profile ? 'Profile' : 'Home';
  const emailLink = supportEmailHref+'?subject='+encodeURIComponent(subject);
  return <main className="wrap support-page stack">
    <Link className="plain support-back" href={backHref}><ArrowLeft size={18} aria-hidden="true"/> {backLabel}</Link>
    <h1>Contact Support</h1>
    <section className="profile-panel stack">
      <p>Include the event name and your order reference when asking about a ticket or payment.</p>
      <a className="button primary support-back" href={emailLink}><Mail size={18} aria-hidden="true"/> Email support</a>
      <DocsBrowserLink>Read the docs</DocsBrowserLink>
    </section>
  </main>;
}
