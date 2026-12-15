'use client';

import { useCallback,useEffect,useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/catalog';
import { supportEmailHref } from '@/lib/help';
import { earlyAccessDisclosure,organizerTermsVersion,type Organizer } from '@/lib/organizer';
import { proPlans,type ProBilling } from '@/lib/pro-plans';
import { useAccount } from '../account';
import { PageSkeleton } from '../page-skeleton';
import { isVerifiedProBadge,ProBadge } from '../pro-badge';
import { OrganizerForm } from './organizer-form';
import { PromoterEarnings } from './promoter-earnings';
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

type PortalProps = {reference?:string;showPlans:boolean;showProfile:boolean;showEarnings:boolean};

export function PromoterPortal(props:PortalProps) {
  const {accountId} = useAccount();
  return <AccountPromoterPortal key={accountId} {...props}/>;
}

function AccountPromoterPortal({reference,showPlans,showProfile,showEarnings}:PortalProps) {
  const {api,accountId} = useAccount();
  const router = useRouter();
  const [billing,setBilling] = useState<ProBilling>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [retry,setRetry] = useState(0);
  const action = useCallback(<T,>(body:object,signal?:AbortSignal)=>api<T>('/api/pro-billing',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,
  }),[api]);

  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    let timer:ReturnType<typeof setTimeout>;
    async function restoreDisclosure<T extends ProBilling>(result:T) {
      if (!accountId || signal.aborted) return result;
      const key = `outsyd:pro-disclosure:${earlyAccessDisclosure}:${accountId}`;
      try {
        if (localStorage.getItem(key)!=='accepted') return result;
        if (result.disclosureAccepted===null) {
          const saved = await action<Pick<ProBilling,'disclosureAccepted'>>({
            action:'disclosure',version:earlyAccessDisclosure,accepted:true,restore:true,
          },signal);
          result = {...result,...saved};
        }
        if (!signal.aborted && result.disclosureAccepted!==null) localStorage.removeItem(key);
      } catch { /* Retry restoring the previous choice on the next visit. */ }
      return result;
    }
    async function load(attempt=0) {
      try {
        const result = await restoreDisclosure(reference
          ? await action<ProBilling & {status:string}>({action:'verify',reference},signal)
          : await api<ProBilling>('/api/pro-billing',{signal}));
        if (signal.aborted) return;
        setBilling(result);
        if ('status' in result && result.status==='pending' && attempt<4) timer=setTimeout(()=>void load(attempt+1),3000);
      } catch (cause) {
        if (signal.aborted) return;
        setError(cause instanceof Error ? cause.message : 'Could not load Outsyd Pro.');
        if (reference) {
          try {
            const result = await restoreDisclosure(await api<ProBilling>('/api/pro-billing',{signal}));
            if (!signal.aborted) setBilling(result);
          } catch {}
        }
      }
    }
    void load();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[accountId,action,api,reference,retry]);

  const refresh = ()=>{setError('');setRetry(value=>value+1);};

  async function run<T,>(body:object,apply:(result:T)=>void) {
    setBusy(true);setError('');
    try {apply(await action<T>(body));}
    catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not complete this action.');}
    finally {setBusy(false);}
  }
  const go = (body:object)=>void run<{url:string}>(body,({url})=>window.location.assign(url));
  async function changeDisclosure(accepted:boolean) {
    const result = await action<Pick<ProBilling,'disclosureAccepted'>>({action:'disclosure',version:earlyAccessDisclosure,accepted});
    setBilling(current=>current && {...current,...result});
  }
  const register = (organizer:Organizer)=>void run<ProBilling>({action:'register',terms:organizerTermsVersion,organizer},setBilling);
  const chooseFree = ()=>void run<ProBilling>({action:'free'},result=>{
    setBilling(result);
    if (showPlans) router.replace('/promoters');
  });
  const registration = billing?.registration;
  const approved = registration?.state==='approved';
  const restricted = registration && ['suspended','revoked','rejected'].includes(registration.state);
  const submitted = registration && registration.state!=='not_started';
  const paid = billing?.access && billing.access.plan!=='free' ? billing.access : null;
  const canManage = billing?.renewing || paid?.source==='paystack';

  return <>
    {error && <div className="pro-billing-message" role="alert"><p>{error}</p>
      {!billing && <button className="plain" onClick={refresh}>Retry</button>}
      {error.includes('email') && <Link className="plain" href="/profile">Link an email in Profile</Link>}
    </div>}
    {!billing && !error && <PageSkeleton variant="promoters"/>}
    {billing?.administrator && <Link className="plain pro-back-workspace" href="/admin/promoters">Promoter management</Link>}
    {billing?.financeReviewer && <Link className="plain pro-back-workspace" href="/admin/payouts">Finance review</Link>}
    {registration && !approved && (paid || restricted || registration.note || !registration.available) && <section className="profile-panel pro-panel stack">
      {paid && <p className="pro-active">{proPlans.find(plan=>plan.id===paid.plan)?.name} · Active</p>}
      {restricted && <p role="status">Your promoter account is restricted. <a className="plain" href={supportEmailHref}>Contact support</a></p>}
      {registration.note && <p>{registration.note}</p>}
      {!registration.available && <p className="notice">Promoter registration is currently unavailable.</p>}
      {canManage && restricted && <button className="button secondary" disabled={busy} onClick={()=>go({action:'manage'})}>Manage subscription</button>}
    </section>}
    {registration?.available && (registration.state==='not_started' || registration.state==='additional_information_required') &&
      <OrganizerForm details={registration.details} busy={busy} submit={register}/>}
    <ProBadge state={billing?.badge} context="workspace"/>
    {billing?.verification?.deadline && !isVerifiedProBadge(billing.badge) && <p className="notice">Verify your identity by {new Date(billing.verification.deadline).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})}.</p>}
    {billing && submitted && reference && !paid && !error && <div className="pro-billing-message" role="status">
      <p>Payment confirmation is pending. Your paid plan activates when Paystack verifies it.</p>
      <button className="plain" onClick={refresh}>Check payment</button>
    </div>}
    {billing?.access && approved && !showPlans && <PromoterWorkspace key={billing.access.plan+':'+(showEarnings ? 'earnings' : showProfile ? 'profile' : 'events')}
      access={billing.access} test={billing.domain==='test'} showProfile={showProfile} showEarnings={showEarnings}
      payoutPreview={billing.payoutPreview}
      onManage={canManage ? ()=>go({action:'manage'}) : undefined} managing={busy}/>}
    {billing && approved && !billing.access && showEarnings && <>
      <Link className="plain pro-back-workspace" href="/promoters?view=plans">Back to plans</Link>
      {billing.domain==='test' && <p className="notice">Paystack test workspace</p>}
      <PromoterEarnings payoutPreview={billing.payoutPreview}/>
    </>}
    {billing && approved && (!billing.access || showPlans) && !showEarnings && <>
      {showPlans && billing.access && <Link className="plain pro-back-workspace" href="/promoters">Back to workspace</Link>}
      {!billing.access && <Link className="plain pro-back-workspace" href="/promoters?view=earnings">Earnings &amp; Payouts</Link>}
      {canManage && <div className="pro-billing-message">
        <p>To change plans, turn off renewal in Paystack. You can choose a different plan after your current paid period ends.</p>
        <button className="button secondary" disabled={busy} onClick={()=>go({action:'manage'})}>Manage subscription</button>
      </div>}
      {billing.domain==='test' && <p className="notice">Paystack test mode. Use a test card for this workspace.</p>}
      <PromoterPlans available={billing.available} checkoutBlock={billing.checkoutBlock} pending={billing.pending} busy={busy} renewing={billing.renewing}
        active={billing.access} disclosureAccepted={billing.disclosureAccepted} onDisclosure={changeDisclosure} onFree={chooseFree}
        onSubscribe={(plan,cycle)=>go({action:'checkout',plan,cycle,disclosure:earlyAccessDisclosure})}/>
    </>}
    {billing?.history.length ? <details className="profile-panel pro-panel">
      <summary>Subscription payments</summary>
      <ul className="pro-payment-history">{billing.history.map(item=><li key={item.reference}>
        <strong>{money(item.amount)}</strong> · {new Date(item.paid_at).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})}
        {item.reversed_at && ' · Reversed'} <span className="muted">{item.reference}</span>
        {' '}<button className="plain" type="button" onClick={()=>downloadReceipt(item)}>Download receipt</button>
      </li>)}</ul>
      <a className="plain" href={supportEmailHref}>Request a receipt or billing help</a>
    </details> : null}
  </>;
}
