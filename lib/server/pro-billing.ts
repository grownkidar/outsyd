import 'server-only';

import { randomUUID } from 'node:crypto';
import { proPlans,proPrice,proReferencePrefix,type BillingCycle,type ProAccess,type ProBilling,type ProPlan } from '@/lib/pro-plans';
import { linkedEmail } from './auth';
import { db,RequestError,required } from './db';
import { hasHostedDatabase,paystackTestMode } from './mode';
import { requestPaystack } from './payments';
import { requireCompletedProfile } from './profiles';
import { isOrganizerAdmin,promoterRegistration,registrationStatus,requireOrganizer } from './promoter-registration';
import { earlyAccessDisclosure } from '@/lib/organizer';
import { identitySummary } from './promoter-identity';
import { isFinanceReviewer,livePayoutsEnabled,testPayoutsEnabled } from './payout-mode';

type Domain = 'live'|'test';
type Purchase = {
  id:string;privy_did:string;plan:ProPlan;cycle:BillingCycle;domain:Domain;provider_plan:string;
  email:string;amount:number;checkout_url:string|null;paid_at:string|null;created_at:string;
};
type Membership = {
  privy_did:string;domain:Domain;checkout_id:string;plan:ProPlan;cycle:BillingCycle;provider_plan:string;
  customer_code:string;customer_id:number;subscription_code:string|null;provider_status:string|null;paid_until:string;
};
type GatewayPlan = {id:number;plan_code:string;amount:number;interval:string;currency:string;domain:Domain;is_archived?:boolean;is_deleted?:boolean};
type Charge = {
  reference:string;amount:number;currency:string;domain:Domain;status:string;channel:string;paid_at:string;
  customer:{id:number;customer_code:string;email:string};plan?:unknown;plan_object?:{plan_code?:string};
};
type Subscription = {
  subscription_code:string;domain:Domain;status:string;amount:number;createdAt?:string;created_at?:string;
  customer:{id:number;customer_code:string};plan:{id:number;plan_code:string};next_payment_date?:string;
  most_recent_invoice?:Invoice;
};
type Invoice = {
  subscription?:{subscription_code?:string;plan?:{plan_code?:string}};
  paid?:boolean;status?:string;period_end?:string;transaction?:number|{reference?:string};
};

export const proDomain = ():Domain => paystackTestMode() ? 'test' : 'live';
const providerPlan = (plan:ProPlan,cycle:BillingCycle) => process.env['PAYSTACK_PRO_'+plan.toUpperCase()+'_'+(cycle === 'monthly' ? 'MONTHLY' : 'ANNUAL')]?.trim();
const validCode = (value:unknown,prefix:string):value is string =>
  typeof value === 'string' && value.startsWith(prefix+'_') && /^[A-Z]+_[a-zA-Z0-9]+$/.test(value);
const validReference = (value:unknown):value is string => typeof value === 'string' && /^[a-zA-Z0-9.=_-]{1,120}$/.test(value);

function proCheckoutBlock():ProBilling['checkoutBlock'] {
  if (!hasHostedDatabase() || !/^sk_(test|live)_/.test(process.env.PAYSTACK_SECRET_KEY?.trim() ?? '') || !process.env.APP_URL?.trim()) {
    return 'billing_configuration';
  }
  if (!process.env.PRIVY_APP_SECRET?.trim()) return 'account_email_check';
  return null;
}

async function getMembership(did:string) {
  if (!hasHostedDatabase()) return null;
  const {data,error} = await db().from('pro_memberships').select('*').eq('privy_did',did).eq('domain',proDomain()).maybeSingle();
  if (error) throw error;
  return data as Membership|null;
}

async function getProGrant(did:string,domain:Domain) {
  const {data,error} = await db().from('pro_premium_access_grants').select('plan,expires_at')
    .eq('privy_did',did).eq('domain',domain).is('revoked_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
  if (error) throw error;
  return data as {plan:ProPlan;expires_at:string}|null;
}

async function proDisclosure(did:string):Promise<boolean|null> {
  const {data,error} = await db().from('pro_disclosure_acknowledgements').select('accepted')
    .eq('privy_did',did).eq('disclosure_version',earlyAccessDisclosure).maybeSingle();
  if (error) throw error;
  return data?.accepted ?? null;
}

export async function saveProDisclosure(did:string,accepted:boolean,restore=false) {
  const {data,error} = await db().from('pro_disclosure_acknowledgements').upsert({
    privy_did:did,disclosure_version:earlyAccessDisclosure,accepted,updated_at:new Date().toISOString(),
  },{onConflict:'privy_did,disclosure_version',ignoreDuplicates:restore}).select('accepted').maybeSingle();
  if (error) throw error;
  return {disclosureAccepted:data?.accepted ?? await proDisclosure(did)};
}

export async function proStatus(did:string) {
  const domain = proDomain();
  const payoutPreview = testPayoutsEnabled() || livePayoutsEnabled();
  const checkoutBlock = proCheckoutBlock();
  const available = Object.fromEntries(proPlans.map(({id})=>[id,{
    monthly:!checkoutBlock && validCode(providerPlan(id,'monthly'),'PLN'),
    annually:!checkoutBlock && validCode(providerPlan(id,'annually'),'PLN'),
  }]));
  if (!hasHostedDatabase()) return {access:null as ProAccess,pending:null,available,checkoutBlock,domain,renewing:false,disclosureAccepted:null,registration:registrationStatus(null),badge:null,history:[]};
  const [membership,grant,open,registration,badge,history,verification,disclosureAccepted] = await Promise.all([
    getMembership(did),getProGrant(did,domain),
    db().from('pro_checkouts').select('id,plan,cycle').eq('privy_did',did).eq('domain',domain).is('paid_at',null).maybeSingle(),
    promoterRegistration(did,domain),
    db().rpc('outsyd_promoter_badge',{p_did:did,p_domain:domain}),
    db().from('pro_payments').select('reference,amount,paid_at,reversed_at,pro_checkouts!inner(privy_did,domain)')
      .eq('pro_checkouts.privy_did',did).eq('pro_checkouts.domain',domain).order('paid_at',{ascending:false}).limit(30),
    identitySummary(did,domain),
    proDisclosure(did),
  ]);
  if (open.error) throw open.error;
  if (badge.error) throw badge.error;
  if (history.error) throw history.error;
  const paid = membership && Date.parse(membership.paid_until)>Date.now() ? membership : null;
  const useGrant = grant && (!paid || (grant.plan==='premium' && paid.plan!=='premium'));
  const access:ProAccess = useGrant ? {plan:grant.plan,source:'grant',paidUntil:grant.expires_at} : paid ? {
    plan:paid.plan,source:'paystack',cycle:paid.cycle,paidUntil:paid.paid_until,status:paid.provider_status,
  } : registration?.free_activated_at && registration.organizer_status==='approved' ? {plan:'free'} : null;
  return {access,pending:open.data ? {...open.data,reference:proReferencePrefix+open.data.id} : null,available,checkoutBlock,domain,
    registration:registrationStatus(registration),badge:badge.data,
    verification:badge.data?.startsWith('waived_') ? {...verification,deadline:null,status:'waived'} : verification,
    disclosureAccepted,administrator:isOrganizerAdmin(did),payoutPreview,financeReviewer:isFinanceReviewer(did),
    history:history.data.map(({reference,amount,paid_at,reversed_at})=>({reference,amount,paid_at,reversed_at})),
    renewing:Boolean(membership && ['active','attention'].includes(membership.provider_status ?? ''))};
}

async function getPurchase(id:string,did?:string) {
  let query = db().from('pro_checkouts').select('*').eq('id',id).eq('domain',proDomain());
  if (did) query = query.eq('privy_did',did);
  const {data,error} = await query.maybeSingle();
  if (error) throw error;
  return data as Purchase|null;
}

async function gatewayPlan(code:string) {
  return requestPaystack<GatewayPlan>('plan/'+encodeURIComponent(code));
}

export async function startProCheckout(did:string,plan:ProPlan,cycle:BillingCycle) {
  const code = providerPlan(plan,cycle);
  const domain = proDomain();
  const checkoutBlock = proCheckoutBlock();
  if (checkoutBlock==='account_email_check') throw new RequestError('Paid checkout is unavailable while the linked-email service is being configured.',503);
  if (checkoutBlock || !validCode(code,'PLN')) {
    throw new RequestError('Paystack checkout for this plan is awaiting configuration.',503);
  }
  const amount = proPrice(proPlans.find(({id})=>id===plan)!.monthlyKobo,cycle);
  await requireOrganizer(did,domain);
  if (await getProGrant(did,domain)) throw new RequestError('Your complimentary Outsyd Pro access is already active.',409);
  const [gateway,email,disclosureAccepted] = await Promise.all([
    gatewayPlan(code),linkedEmail(did),proDisclosure(did),requireCompletedProfile(did),
  ]);
  if (!disclosureAccepted) throw new RequestError('Accept the Early Access terms before subscribing.',409);
  if (gateway.is_archived || gateway.is_deleted) throw new RequestError('This Paystack plan is temporarily unavailable.',503);
  if (gateway.plan_code!==code || gateway.amount!==amount || gateway.currency!=='NGN' || gateway.domain!==domain || gateway.interval!==cycle) {
    throw new RequestError('This Paystack plan has a different price, currency, or billing interval.',503);
  }
  const database = db();
  const {data,error} = await database.rpc('outsyd_reserve_pro_checkout',{
    p_id:randomUUID(),p_did:did,p_plan:plan,p_cycle:cycle,p_provider:code,p_domain:domain,p_email:email,p_amount:amount,
  });
  if (error?.code === 'P0001') throw new RequestError(error.message,409);
  if (error) throw error;
  const order = data as Purchase;
  const disclosure = await database.from('pro_checkouts').update({
    disclosure_version:earlyAccessDisclosure,disclosure_accepted_at:new Date().toISOString(),
  }).eq('id',order.id).eq('privy_did',did).is('disclosure_accepted_at',null);
  if (disclosure.error) throw disclosure.error;
  if (order.checkout_url) return {url:order.checkout_url};
  if (order.email!==email || order.provider_plan!==code) throw new RequestError('Billing details changed. Contact support to resume this checkout.',409);
  const callback = new URL('/promoters',required('APP_URL'));
  const reference = proReferencePrefix+order.id;
  const session = await requestPaystack<{authorization_url:string;reference:string}>('transaction/initialize',{
    email,amount,currency:'NGN',plan:code,channels:['card'],reference,callback_url:callback.href,
  }).catch(async(error:unknown)=>{
    const existing = await getPurchase(order.id,did);
    if (existing?.checkout_url) return {authorization_url:existing.checkout_url,reference};
    throw error;
  });
  const url = new URL(session.authorization_url);
  if (session.reference!==reference || url.protocol!=='https:' || url.hostname!=='checkout.paystack.com') throw new Error('Unexpected Paystack checkout session.');
  const update = await database.from('pro_checkouts').update({checkout_url:url.href}).eq('id',order.id).eq('privy_did',did);
  if (update.error) throw update.error;
  return {url:url.href};
}

export function proPeriodEnd(paidAt:string,cycle:BillingCycle) {
  const date = new Date(paidAt);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth()+(cycle==='monthly' ? 1 : 12));
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  date.setUTCDate(Math.min(day,last.getUTCDate()));
  return date.toISOString();
}

function verifiedCharge(transaction:Charge,reference:string,order:Purchase) {
  if (transaction.reference!==reference || transaction.amount!==order.amount || transaction.currency!=='NGN' ||
    transaction.domain!==order.domain || transaction.channel!=='card' || !Number.isFinite(Date.parse(transaction.paid_at)) ||
    transaction.customer?.email?.trim().toLowerCase()!==order.email || !Number.isSafeInteger(transaction.customer.id) ||
    !validCode(transaction.customer.customer_code,'CUS') ||
    (transaction.plan_object?.plan_code && transaction.plan_object.plan_code!==order.provider_plan) ||
    (validCode(transaction.plan,'PLN') && transaction.plan!==order.provider_plan)) {
    throw new Error('The verified Paystack charge does not match the stored Pro checkout.');
  }
}

async function storePayment(order:Purchase,transaction:Charge,subscription?:string,periodEnd?:string) {
  const paidUntil = proPeriodEnd(transaction.paid_at,order.cycle);
  const end = Date.parse(periodEnd ?? '');
  const boundedEnd = end>Date.parse(transaction.paid_at) && Math.abs(end-Date.parse(paidUntil))<3*86400000
    ? new Date(end).toISOString() : paidUntil;
  const {data,error} = await db().rpc('outsyd_settle_pro_payment',{
    p_id:order.id,p_reference:transaction.reference,p_amount:transaction.amount,p_paid_at:transaction.paid_at,
    p_until:boundedEnd,p_customer:transaction.customer.customer_code,p_customer_id:transaction.customer.id,
    p_subscription:subscription ?? null,p_status:null,
  });
  if (error) throw error;
  return Boolean(data);
}

export async function verifyProCheckout(id:string,did?:string) {
  const order = await getPurchase(id,did);
  if (!order) return 'missing';
  if (order.paid_at) return 'paid';
  const reference = proReferencePrefix+order.id;
  const transaction = await requestPaystack<Charge>('transaction/verify/'+encodeURIComponent(reference));
  if (transaction.status!=='success') return 'pending';
  verifiedCharge(transaction,reference,order);
  await storePayment(order,transaction);
  return 'paid';
}

function subscriptionMatches(membership:Membership,subscription:Subscription) {
  return validCode(subscription.subscription_code,'SUB') && subscription.domain===membership.domain &&
    subscription.customer?.id===membership.customer_id && subscription.customer?.customer_code===membership.customer_code &&
    subscription.plan?.plan_code===membership.provider_plan;
}

async function attachSubscription(membership:Membership,subscription:Subscription) {
  if (!subscriptionMatches(membership,subscription) ||
    (membership.subscription_code && membership.subscription_code!==subscription.subscription_code)) return false;
  const query = db().from('pro_memberships').update({
    subscription_code:subscription.subscription_code,provider_status:subscription.status,checked_at:new Date().toISOString(),
  }).eq('checkout_id',membership.checkout_id).eq('domain',membership.domain);
  const {error} = await (membership.subscription_code
    ? query.eq('subscription_code',membership.subscription_code) : query.is('subscription_code',null));
  if (error) throw error;
  return true;
}

async function discoverSubscription(membership:Membership) {
  const [plan,order] = await Promise.all([gatewayPlan(membership.provider_plan),getPurchase(membership.checkout_id)]);
  if (!order?.paid_at) return null;
  const subscriptions = await requestPaystack<Subscription[]>('subscription?customer='+membership.customer_id+'&plan='+plan.id+'&perPage=10');
  const candidates = subscriptions.filter(item=>{
    const created = Date.parse(item.createdAt ?? item.created_at ?? '');
    return subscriptionMatches(membership,item) && Math.abs(Date.parse(order.paid_at!)-created)<15*60000;
  });
  if (candidates.length!==1) return null;
  return candidates[0];
}

async function settleRenewal(membership:Membership,invoice:Invoice) {
  if (invoice.paid!==true && invoice.status!=='success' && invoice.status!=='paid') return;
  const transactionId = invoice.transaction;
  const fetched = typeof transactionId==='number' && Number.isSafeInteger(transactionId) && transactionId>0
    ? await requestPaystack<Charge>('transaction/'+transactionId) : undefined;
  const reference = typeof transactionId==='object' && transactionId!==null ? transactionId.reference : fetched?.reference;
  if (!validReference(reference) || reference.startsWith(proReferencePrefix) || !membership.subscription_code) return;
  const [order,transaction] = await Promise.all([
    getPurchase(membership.checkout_id),fetched ?? requestPaystack<Charge>('transaction/verify/'+encodeURIComponent(reference)),
  ]);
  if (!order || transaction.status!=='success') return;
  verifiedCharge(transaction,reference,order);
  if (transaction.customer.customer_code!==membership.customer_code || transaction.customer.id!==membership.customer_id ||
      Date.parse(transaction.paid_at)<=Date.parse(order.paid_at ?? '')) throw new Error('Renewal did not match the subscription.');
  await storePayment(order,transaction,membership.subscription_code,invoice.period_end);
}

async function findSubscription(code:string) {
  return requestPaystack<Subscription>('subscription/'+encodeURIComponent(code));
}

export async function handleProPaystack(event:{event:string;data?:unknown}) {
  if (!event.data || typeof event.data!=='object') return;
  const data = event.data as Invoice & {reference?:string;subscription_code?:string};
  if (event.event==='charge.success' && data.reference?.startsWith(proReferencePrefix)) {
    const id = data.reference.slice(proReferencePrefix.length);
    if (/^[a-f0-9-]{36}$/i.test(id)) await verifyProCheckout(id);
    return;
  }
  if (event.event==='refund.processed' || event.event==='charge.dispute.resolve') {
    const reversal = event.data as {transaction?:{reference?:string};transaction_reference?:string};
    const reference = reversal.transaction?.reference ?? reversal.transaction_reference;
    if (!validReference(reference)) return;
    const {data:payment,error} = await db().from('pro_payments').select('amount,pro_checkouts!inner(domain)')
      .eq('reference',reference).eq('pro_checkouts.domain',proDomain()).is('reversed_at',null).maybeSingle();
    if (error) throw error;
    if (!payment) return;
    const charge = await requestPaystack<Charge>('transaction/verify/'+encodeURIComponent(reference));
    if (charge.reference!==reference || charge.domain!==proDomain() || charge.amount!==payment.amount ||
      charge.currency!=='NGN' || charge.status!=='reversed') return;
    if (event.event==='refund.processed' && (event.data as {amount?:number}).amount!==payment.amount) return;
    const result = await db().rpc('outsyd_reverse_pro_charge',{p_reference:reference,p_domain:proDomain()});
    if (result.error) throw result.error;
    return;
  }
  if (!['subscription.create','subscription.not_renew','subscription.disable','invoice.payment_failed','invoice.update'].includes(event.event)) return;
  const code = data.subscription_code ?? data.subscription?.subscription_code;
  if (!validCode(code,'SUB')) return;
  const database = db();
  const linked = await database.from('pro_memberships').select('*').eq('subscription_code',code).eq('domain',proDomain()).maybeSingle();
  if (linked.error) throw linked.error;
  let membership = linked.data as Membership|null;
  if (!membership && (event.event==='subscription.create' || event.event==='invoice.update')) {
    const subscription = await findSubscription(code);
    const eligible = await database.from('pro_memberships').select('*').eq('domain',subscription.domain)
      .eq('customer_code',subscription.customer.customer_code).eq('provider_plan',subscription.plan.plan_code).is('subscription_code',null).limit(2);
    if (eligible.error) throw eligible.error;
    if (eligible.data.length===1) {
      membership = eligible.data[0] as Membership;
      const order = await getPurchase(membership.checkout_id);
      const created = Date.parse(subscription.createdAt ?? subscription.created_at ?? '');
      if (order?.paid_at && Math.abs(Date.parse(order.paid_at)-created)<15*60000 && await attachSubscription(membership,subscription)
        && event.event==='invoice.update') await settleRenewal({...membership,subscription_code:code},data);
    }
    return;
  }
  if (!membership) return;
  if (event.event==='invoice.update') await settleRenewal(membership,data);
  else await attachSubscription(membership,await findSubscription(code));
}

export async function manageProBilling(did:string) {
  const membership = await getMembership(did);
  if (!membership) throw new RequestError('Your subscription was not found.',404);
  let code = membership.subscription_code;
  if (!code) {
    const found = await discoverSubscription(membership);
    if (found && await attachSubscription(membership,found)) code = found.subscription_code;
  }
  if (!code) throw new RequestError('Paystack is still linking your subscription. Try again shortly.',409);
  const result = await requestPaystack<{link:string}>('subscription/'+encodeURIComponent(code)+'/manage/link');
  const url = new URL(result.link);
  if (url.protocol!=='https:' || url.hostname!=='paystack.com' || !url.pathname.startsWith('/manage/subscriptions/')) {
    throw new Error('Unexpected subscription management URL.');
  }
  return {url:url.href};
}

export async function reconcileProBilling() {
  if (!process.env.PAYSTACK_SECRET_KEY) return;
  const database = db();
  const now = new Date().toISOString();
  const [pending,links] = await Promise.all([
    database.from('pro_checkouts').select('id').eq('domain',proDomain()).is('paid_at',null).not('checkout_url','is',null)
      .order('checked_at',{ascending:true,nullsFirst:true}).limit(1),
    database.from('pro_memberships').select('*').eq('domain',proDomain())
      .or('subscription_code.is.null,paid_until.lte.'+new Date(Date.now()+86400000).toISOString())
      .order('checked_at',{ascending:true,nullsFirst:true}).limit(1),
  ]);
  if (pending.error) throw pending.error;
  if (links.error) throw links.error;
  const checkout = pending.data[0];
  const membership = links.data[0] as Membership|undefined;
  await Promise.allSettled([
    checkout && (async()=>{
      await database.from('pro_checkouts').update({checked_at:now}).eq('id',checkout.id);
      await verifyProCheckout(checkout.id);
    })(),
    membership && (async()=>{
      await database.from('pro_memberships').update({checked_at:now}).eq('checkout_id',membership.checkout_id);
      const subscription = membership.subscription_code ? await findSubscription(membership.subscription_code) : await discoverSubscription(membership);
      if (subscription && await attachSubscription(membership,subscription) && subscription.most_recent_invoice) {
        await settleRenewal({...membership,subscription_code:subscription.subscription_code},subscription.most_recent_invoice);
      }
    })(),
  ]);
}
