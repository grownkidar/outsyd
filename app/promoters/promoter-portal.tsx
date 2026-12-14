'use client';

import { useCallback,useEffect,useState } from 'react';
import Link from 'next/link';
import { money } from '@/lib/catalog';
import { earlyAccessDisclosure,organizerTermsVersion,type Organizer } from '@/lib/organizer';
import { proPlans,type ProBilling } from '@/lib/pro-plans';
import { useAccount } from '../account';
import { PageSkeleton } from '../page-skeleton';
import { ProBadge } from '../pro-badge';
import { OrganizerForm } from './organizer-form';
import { PromoterPlans } from './promoter-plans';
import { PromoterWorkspace } from './promoter-workspace';

function downloadReceipt(payment:ProBilling['history'][number]) {
  const details = ['Outsyd Pro subscription receipt','Reference '+payment.reference,
    'Amount '+money(payment.amount),'Paid '+new Date(payment.paid_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}),
    payment.reversed_at ? 'Status Reversed' : 'Status Paid'];
  const url = URL.createObjectURL(new Blob([details.join('\n')],{type:'text/plain;charset=utf-8'}));
  const link = document.createElement('a');
  link.href=url;
  link.download='outsyd-pro-receipt.txt';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function PromoterPortal({reference}:{reference?:string}) {
  const {accountId} = useAccount();
  return <AccountPromoterPortal key={accountId} reference={reference}/>;
}

function AccountPromoterPortal({reference}:{reference?:string}) {
  const {api} = useAccount();
  const [billing,setBilling] = useState<ProBilling>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [retry,setRetry] = useState(0);
  const [showPlans,setShowPlans] = useState(false);
  const action = useCallback(<T,>(body:object,signal?:AbortSignal)=>api<T>('/api/pro-billing',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,
  }),[api]);

  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    let timer:ReturnType<typeof setTimeout>;
    async function load(attempt=0) {
      try {
        const result = reference
          ? await action<ProBilling & {status:string}>({action:'verify',reference},signal)
          : await api<ProBilling>('/api/pro-billing',{signal});
        if (signal.aborted) return;
        setBilling(result);
        if ('status' in result && result.status==='pending' && attempt<4) timer=setTimeout(()=>void load(attempt+1),3000);
      } catch (cause) {
        if (signal.aborted) return;
        setError(cause instanceof Error ? cause.message : 'Could not load Outsyd Pro.');
        if (reference) {
          try {
            const result = await api<ProBilling>('/api/pro-billing',{signal});
            if (!signal.aborted) setBilling(result);
          } catch {}
        }
      }
    }
    void load();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[action,api,reference,retry]);

  const refresh = ()=>{setError('');setRetry(value=>value+1);};

  async function run<T,>(body:object,apply:(result:T)=>void) {
    setBusy(true);setError('');
    try {apply(await action<T>(body));}
    catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not complete this action.');}
    finally {setBusy(false);}
  }
  const go = (body:object)=>void run<{url:string}>(body,({url})=>window.location.assign(url));
  const register = (organizer:Organizer)=>void run<ProBilling>({action:'register',terms:organizerTermsVersion,organizer},setBilling);
  const registration = billing?.registration;
  const approved = registration?.state==='approved';
  const restricted = registration && ['suspended','revoked','rejected'].includes(registration.state);
  const submitted = registration && registration.state!=='not_started';
  const paid = billing?.access && billing.access.plan!=='free' ? billing.access : null;

  return <>
    {error && <div className="pro-billing-message" role="alert"><p>{error}</p>
      {!billing && <button className="plain" onClick={refresh}>Retry</button>}
      {error.includes('email') && <Link className="plain" href="/profile">Link an email in Profile</Link>}
    </div>}
    {!billing && !error && <PageSkeleton variant="promoters"/>}
    {billing?.administrator && <Link className="plain pro-back-workspace" href="/admin/promoters">Organizer review</Link>}
    {registration && !approved && (paid || restricted || registration.note || !registration.available || registration.state==='pending_review') && <section className="profile-panel pro-panel stack">
      {paid && <p className="pro-active">{proPlans.find(plan=>plan.id===paid.plan)?.name} · Active</p>}
      {registration.state==='pending_review' && <p role="status">Your organizer application is under review. Publishing and your public checkmark become available after approval.</p>}
      {restricted && <p role="status">Your organizer account is restricted. <Link className="plain" href="/contact-support">Contact support</Link></p>}
      {registration.note && <p>{registration.note}</p>}
      {!registration.available && <p className="notice">Organizer registration is currently unavailable.</p>}
      {paid && restricted && <button className="button secondary" disabled={busy} onClick={()=>go({action:'manage'})}>Manage subscription</button>}
    </section>}
    {registration?.available && (registration.state==='not_started' || registration.state==='additional_information_required') &&
      <OrganizerForm details={registration.details} busy={busy} submit={register}/>}
    {billing?.badge && <ProBadge state={billing.badge}/>}
    {billing?.verification?.deadline && <p className="notice">Verify your identity by {new Date(billing.verification.deadline).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})} to retain your checkmark.</p>}
    {billing && submitted && reference && !paid && !error && <div className="pro-billing-message" role="status">
      <p>Payment confirmation is pending. Your paid plan activates when Paystack verifies it.</p>
      <button className="plain" onClick={refresh}>Check payment</button>
    </div>}
    {billing?.access && submitted && !restricted && !showPlans && <PromoterWorkspace key={billing.access.plan}
      access={billing.access} approved={approved} test={billing.domain==='test'}
      onManage={()=>go({action:'manage'})} onUpgrade={()=>setShowPlans(true)} managing={busy}/>}
    {billing && submitted && !restricted && (!billing.access || showPlans) && <>
      {showPlans && <button className="plain pro-back-workspace" onClick={()=>setShowPlans(false)}>Back to workspace</button>}
      {(billing.renewing || paid) && <div className="pro-billing-message">
        <p>To change plans, turn off renewal in Paystack. You can choose a different plan after your current paid period ends.</p>
        <button className="button secondary" disabled={busy} onClick={()=>go({action:'manage'})}>Manage subscription</button>
      </div>}
      {billing.domain==='test' && <p className="notice">Paystack test mode. Use a test card for this workspace.</p>}
      <PromoterPlans available={billing.available} pending={billing.pending} busy={busy || billing.renewing || Boolean(paid)}
        approved={approved} freeActive={billing.access?.plan==='free'}
        onSubscribe={(plan,cycle)=>go({action:'checkout',plan,cycle,disclosure:earlyAccessDisclosure})}/>
    </>}
    {billing?.history.length ? <details className="profile-panel pro-panel">
      <summary>Subscription payments</summary>
      <ul className="pro-payment-history">{billing.history.map(item=><li key={item.reference}>
        <strong>{money(item.amount)}</strong> · {new Date(item.paid_at).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})}
        {item.reversed_at && ' · Reversed'} <span className="muted">{item.reference}</span>
        {' '}<button className="plain" type="button" onClick={()=>downloadReceipt(item)}>Download receipt</button>
      </li>)}</ul>
      <Link className="plain" href="/contact-support">Request a receipt or billing help</Link>
    </details> : null}
  </>;
}
