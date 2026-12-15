'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { money } from '@/lib/catalog';
import { freeProPlan,proPlans,proPrice,type BillingCycle,type ProAccess,type ProBilling,type ProPlan } from '@/lib/pro-plans';

const cards = [freeProPlan,...proPlans] as const;

export function PromoterPlans({available,checkoutBlock,pending,busy,renewing,active,disclosureAccepted,onDisclosure,onFree,onSubscribe}:{
  available:Record<ProPlan,Record<BillingCycle,boolean>>;pending:{plan:ProPlan;cycle:BillingCycle}|null;
  checkoutBlock:ProBilling['checkoutBlock'];
  busy:boolean;renewing:boolean;active:ProAccess;disclosureAccepted:boolean|null;
  onDisclosure:(accepted:boolean)=>Promise<void>;onFree:()=>void;onSubscribe:(plan:ProPlan,cycle:BillingCycle)=>void;
}) {
  const [selection,setCycle] = useState<BillingCycle>('monthly');
  const [savingDisclosure,setSavingDisclosure] = useState<boolean|null>(null);
  const [disclosureError,setDisclosureError] = useState('');
  const accepted = savingDisclosure ?? disclosureAccepted ?? false;
  const cycle = pending?.cycle ?? selection;
  const unit = cycle === 'annually' ? 'year' : 'month';
  const paid = active && active.plan!=='free';

  async function changeAcceptance(checked:boolean) {
    setSavingDisclosure(checked);
    setDisclosureError('');
    try { await onDisclosure(checked); }
    catch { setDisclosureError('Could not save your choice. Please try again.'); }
    finally { setSavingDisclosure(null); }
  }

  return <section className="pro-plans" aria-labelledby="pro-plans-title">
    <div className="pro-section-heading">
      <h2 id="pro-plans-title">Subscribe to Outsyd Pro</h2>
      <fieldset className="pro-billing" aria-label="Billing cycle">
        {(['monthly','annually'] as const).map((value)=><label key={value}>
          <input name="billing-cycle" type="radio" value={value} checked={cycle===value} disabled={busy || Boolean(pending)} onChange={()=>setCycle(value)}/>
          <span>{value==='monthly' ? 'Monthly' : 'Annually'}</span>
        </label>)}
      </fieldset>
    </div>
    <div className="pro-plan-grid">
      {cards.map(plan=>{
        const id = plan.id;
        const isFree = id==='free';
        const isActive = active?.plan===id;
        return <article key={id} className="pro-plan" data-plan={id}>
          <div className="pro-plan-cover">
            <img src={'/assets/pro-'+id+'.webp'}
              srcSet={'/assets/pro-'+id+'.webp 900w, /assets/pro-'+id+'-cover.webp 1440w'}
              sizes="(max-width: 950px) 100vw, 30vw" alt="" width="1440" height="960"/>
            <div className="pro-plan-cover-text">
              <span className="pro-wordmark"><img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" width="105" height="26"/> Pro</span>
              <h3>{plan.name}</h3>
            </div>
          </div>
          <div className="pro-plan-content">
            <div className="pro-plan-intro"><p className="muted">{plan.audience}</p></div>
            <p className="pro-plan-price"><strong>{money(proPrice(plan.monthlyKobo,cycle))}</strong>{!isFree && <span> / {unit}</span>}</p>
            {isActive ? <p className="pro-active pro-card-active">Active</p>
              : isFree ? <button className="button secondary" type="button" disabled={busy || Boolean(paid)} onClick={onFree}>Choose Free</button>
                : <button className={'button '+(id==='premium' ? 'primary' : 'secondary')} type="button"
                  disabled={!accepted || savingDisclosure!==null || busy || renewing || Boolean(paid) || !available[id][cycle] || Boolean(pending && pending.plan!==id)}
                  onClick={()=>onSubscribe(id,cycle)}>{pending?.plan===id ? 'Resume checkout' : 'Subscribe to '+plan.name}</button>}
            <p className="pro-plan-headline">{plan.headline}</p>
            <ul>{plan.benefits.map(benefit=><li key={benefit}><Check size={16} aria-hidden="true"/>{benefit}</li>)}</ul>
          </div>
        </article>;
      })}
    </div>
    {!available.basic[cycle] && !available.premium[cycle] && <p className="notice">{checkoutBlock==='account_email_check'
      ? 'Paid checkout is temporarily unavailable while we configure linked-email verification.'
      : checkoutBlock==='billing_configuration' ? 'Paid checkout setup is incomplete.'
        : 'Paystack plans are still being set up for this billing cycle.'}</p>}
    <div className="profile-panel pro-panel stack">
      <p>Paid features and the Early Access checkmark activate after Paystack confirms payment. Once official identity verification is available, you’ll need to complete it to retain your checkmark.</p>
      <label className="choice"><input type="checkbox" checked={accepted} disabled={busy || savingDisclosure!==null}
        onChange={event=>void changeAcceptance(event.target.checked)}/> I understand the Early Access terms.</label>
      {disclosureError && <p className="danger" role="alert">{disclosureError}</p>}
    </div>
  </section>;
}
