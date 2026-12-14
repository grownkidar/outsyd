'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { money } from '@/lib/catalog';
import { freeProPlan,proPlans,proPrice,type BillingCycle,type ProPlan } from '@/lib/pro-plans';

export function PromoterPlans({available,pending,busy,freeBusy,freeActive,onFree,onSubscribe}:{
  available:Record<ProPlan,Record<BillingCycle,boolean>>;pending:{plan:ProPlan;cycle:BillingCycle}|null;
  busy:boolean;onSubscribe:(plan:ProPlan,cycle:BillingCycle)=>void;
  freeBusy:boolean;freeActive:boolean;onFree:()=>void;
}) {
  const [selection,setCycle] = useState<BillingCycle>('monthly');
  const cycle = pending?.cycle ?? selection;
  const unit = cycle === 'annually' ? 'year' : 'month';

  return <div className="pro-plans">
    <div className="pro-section-heading">
      <h2>Plans for event promoters</h2>
      <fieldset className="pro-billing" aria-label="Billing cycle">
        {(['monthly','annually'] as const).map((value)=><label key={value}>
          <input name="billing-cycle" type="radio" value={value} checked={cycle === value} disabled={busy || Boolean(pending)} onChange={()=>setCycle(value)}/>
          <span>{value === 'monthly' ? 'Monthly' : 'Annually'}</span>
        </label>)}
      </fieldset>
    </div>
    <article className="pro-plan pro-free-plan">
      <div><h3>Outsyd Pro {freeProPlan.name}</h3><p>{freeProPlan.benefits[0]}</p></div>
      <strong className="pro-free-price">{money(0)}</strong>
      {freeActive ? <span className="pro-active">Active</span>
        : <button className="button secondary" type="button" disabled={freeBusy} onClick={onFree}>Activate Free</button>}
    </article>
    {!available.basic[cycle] && !available.premium[cycle] && <p className="notice">Subscription checkout will be available once Paystack is connected.</p>}
    <div className="pro-plan-grid">
      {proPlans.map((plan)=><article key={plan.id} className="pro-plan" data-plan={plan.id}>
        <div className="pro-plan-cover">
          <img src={'/assets/pro-'+plan.id+'.webp'}
            srcSet={'/assets/pro-'+plan.id+'.webp 900w, /assets/pro-'+plan.id+'-cover.webp 1440w'}
            sizes="(max-width: 700px) calc(100vw - 32px), (max-width: 920px) calc(100vw - 220px), calc((93.4vw - 209px) / 2)"
            alt="" width="1440" height="960"/>
          <div className="pro-plan-cover-text">
            <span className="pro-wordmark"><img src="/assets/outsyd-mark-dark.svg" alt="Outsyd" width="105" height="26"/> Pro</span>
            <h3>{plan.name}</h3>
          </div>
        </div>
        <div className="pro-plan-content">
          <div className="pro-plan-intro">
            <p className="muted">{plan.audience}</p>
            {plan.id === 'premium' && <span className="pro-recommended">Recommended</span>}
          </div>
          <p className="pro-plan-price"><strong>{money(proPrice(plan.monthlyKobo,cycle))}</strong><span> / {unit}</span></p>
          <button className={'button '+(plan.id === 'premium' ? 'primary' : 'secondary')} type="button"
            disabled={busy || !available[plan.id][cycle] || Boolean(pending && pending.plan!==plan.id)} onClick={()=>onSubscribe(plan.id,cycle)}>
            {pending?.plan===plan.id ? 'Resume checkout' : 'Subscribe to '+plan.name}
          </button>
          <p className="pro-plan-headline">{plan.headline}</p>
          <ul>{plan.benefits.map((benefit)=><li key={benefit}><Check size={16} aria-hidden="true"/>{benefit}</li>)}</ul>
        </div>
      </article>)}
    </div>
  </div>;
}
