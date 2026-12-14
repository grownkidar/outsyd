'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { proPlans,type ProBilling } from '@/lib/pro-plans';
import { useAccount } from '../account';
import { PageSkeleton } from '../page-skeleton';
import { PromoterPlans } from './promoter-plans';
import { PromoterWorkspace } from './promoter-workspace';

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
  const [consent,setConsent] = useState(false);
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
        if ((('status' in result && result.status==='pending') || result.registration.state==='pending') && attempt<4) {
          timer = setTimeout(()=>void load(attempt+1),3000);
        }
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load billing.');
        if (reference && !signal.aborted) {
          try {
            const account = await api<ProBilling>('/api/pro-billing',{signal});
            if (!signal.aborted) setBilling(account);
          } catch { /* Keep the verification error available for retry. */ }
        }
      }
    }
    void load();
    return ()=>{ controller.abort(); clearTimeout(timer); };
  },[action,api,reference,retry]);

  async function go(body:object) {
    setBusy(true);
    setError('');
    try {
      const {url} = await action<{url:string}>(body);
      window.location.assign(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open the next step.');
      setBusy(false);
    }
  }

  async function useFree() {
    setBusy(true);
    setError('');
    try {
      setBilling(await action<ProBilling>({action:'free'}));
      setShowPlans(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not activate Free.');
    } finally {setBusy(false);}
  }

  const registration = billing?.registration;
  const verified = registration?.state==='verified';
  const paid = billing?.access && billing.access.plan!=='free' ? billing.access : null;
  const refresh = ()=>{setError('');setRetry(value=>value+1);};

  return <>
    {error && <div className="pro-billing-message" role="alert">
      <p>{error}</p>
      {!billing && <button className="plain" onClick={refresh}>Retry</button>}
      {error.includes('email') && <Link className="plain" href="/profile">Link an email in Profile</Link>}
    </div>}
    {!billing && !error && <PageSkeleton variant="promoters"/>}
    {billing && registration && !verified && <section className="profile-panel pro-panel stack">
      <h2>Register as a promoter</h2>
      {paid && <p className="pro-active">{proPlans.find(plan=>plan.id===paid.plan)?.name} · Active</p>}
      <p>Verify your Nigerian NIN and take a live selfie with Smile ID to set up your promoter workspace.</p>
      <p className="muted">Smile ID checks your selfie against the photo on your ID record. Outsyd saves your verification status.</p>
      {registration.state==='failed' && <p className="notice" role="status">We couldn’t verify your identity. Check your details and try again.</p>}
      {registration.state==='pending' && <p className="notice" role="status">Verification is pending. Check your status after completing the Smile ID flow.</p>}
      {!registration.available && <p className="notice">Promoter verification is currently unavailable.</p>}
      <label className="choice"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/>
        I agree to share my NIN and live selfie with Smile ID for promoter verification.</label>
      <div className="pro-actions">
        <button className="button primary" disabled={!registration.available || !consent || busy}
          onClick={()=>void go({action:'register',consent:true})}>{registration.state==='pending' ? 'Continue verification' : 'Verify my identity'}</button>
        {registration.state==='pending' && <button className="button secondary" onClick={refresh}>Check status</button>}
        {paid && <button className="button secondary" disabled={busy} onClick={()=>void go({action:'manage'})}>Manage subscription</button>}
      </div>
    </section>}
    {billing && verified && reference && !paid && !error && <div className="pro-billing-message" role="status">
      <p>Payment confirmation is pending. Your paid plan activates when Paystack verifies it.</p>
      <button className="plain" onClick={refresh}>Check payment</button>
    </div>}
    {billing?.access && verified && !showPlans && <PromoterWorkspace access={billing.access} test={billing.domain==='test'}
      onManage={()=>void go({action:'manage'})} onUpgrade={()=>setShowPlans(true)} managing={busy}/>}
    {billing && verified && (!billing.access || showPlans) && <>
      {showPlans && <button className="plain pro-back-workspace" onClick={()=>setShowPlans(false)}>Back to Free workspace</button>}
      {billing.domain==='test' && Object.values(billing.available).some(cycles=>cycles.monthly || cycles.annually) &&
        <p className="notice">Paystack test mode. Use a test card to open a test promoter workspace.</p>}
      {billing.renewing && <div className="pro-billing-message">
        <p>Your subscription needs attention. Manage your Paystack billing to restore access.</p>
        <button className="button secondary" disabled={busy} onClick={()=>void go({action:'manage'})}>Manage subscription</button>
      </div>}
      <PromoterPlans available={billing.available} pending={billing.pending} busy={busy || billing.renewing}
        freeBusy={busy} freeActive={billing.access?.plan==='free'} onFree={()=>void useFree()}
        onSubscribe={(plan,cycle)=>void go({action:'checkout',plan,cycle})}/>
    </>}
  </>;
}
