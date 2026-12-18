'use client';

import { useEffect, useEffectEvent, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useConnectWallet, useCreateWallet, usePrivy, useUser, useWallets } from '@privy-io/react-auth';
import { formatEther } from 'viem';
import { eventDate,eventHref,money,ticketPrice,type CheckoutAvailability,type Event,type Tier } from '@/lib/catalog';
import { profileComplete } from '@/lib/profile';
import { checkoutWallets } from '@/lib/checkout-wallets';
import { withReturnPath } from './return-path';
import { chain, useAccount } from './account';
import { QuantityStepper } from './quantity-stepper';

const methods = [['card','Debit card'], ['bank_transfer','Bank transfer'], ['eth','Ethereum (ETH)']] as const;
type Method = typeof methods[number][0];
type PaymentSession =
  | { id: string; url: string }
  | { id: string; chainId: number; recipient: string; data: string; value: string; hash: string | null };

export function TicketOptions({event,tier,pricingAt,selectTier}:{
  event:Event;tier:Tier;pricingAt:number;selectTier:(id:string)=>void;
}) {
  const cutoff = tier.sales_cutoff_at;
  const scheduled = cutoff && Date.parse(cutoff)>pricingAt;
  return <><fieldset className="event-tier-options">
    <legend>Ticket type</legend>
    {event.ticket_types.map((item)=><label className="choice event-tier" key={item.id}>
      <input type="radio" name="ticket-type" value={item.id} checked={item.id === tier.id} onChange={()=>selectTier(item.id)}/>
      <strong>{item.name}</strong><span>{event.sandbox ? 'Free' : ticketPrice(item.price_kobo)}</span>
    </label>)}
  </fieldset>
    {scheduled && <p className="muted">{tier.late_price_kobo!=null ? 'Price increases to '+money(tier.late_price_kobo)+' on ' : 'Sales for this tier close on '}
      <time dateTime={cutoff}>{eventDate(cutoff,true)} WAT</time>.</p>}
  </>;
}

export default function Checkout({event,tier,pricingAt,selectTier,availability,requestSignIn,showTickets,mobileSave,initialQuantity,backHref}: {
  event:Event;tier:Tier;pricingAt:number;selectTier:(id:string)=>void;availability:CheckoutAvailability;
  requestSignIn:(quantity:number)=>void;showTickets:(id:string,confirmed?:boolean)=>void;mobileSave:ReactNode;initialQuantity:number;backHref:string;
}) {
  const { authenticated, ready, user } = usePrivy();
  const router = useRouter();
  const { profile, profileLoading, api: privateApi } = useAccount();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { connectWallet } = useConnectWallet();
  const { refreshUser } = useUser();
  const [refreshedAccount,setRefreshedAccount] = useState<string>();
  const [creatingWallet,setCreatingWallet] = useState(false);
  const [walletChoice,setWalletChoice] = useState('');
  const [method,setMethod] = useState<Method>('card');
  const [email,setEmail] = useState('');
  const [promo,setPromo] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const customerLimit = event.max_tickets_per_user ?? 1;
  const limit = event.sandbox ? 1 : Math.min(customerLimit,event.max_tickets_per_transaction ?? customerLimit);
  const [quantitySelection,setQuantity] = useState(initialQuantity);
  const quantity = Math.min(quantitySelection,limit);
  const accountId = authenticated ? user?.id : undefined;
  const refreshWalletLinks = useEffectEvent(refreshUser);
  useEffect(()=>{
    if (!accountId) return;
    let current = true;
    refreshWalletLinks().catch(()=>{}).finally(()=>{if (current) setRefreshedAccount(accountId);});
    return ()=>{current=false;};
  },[accountId]);

  const linkedAddresses = user?.linkedAccounts.flatMap((account) =>
    account.type === 'wallet' && account.chainType === 'ethereum' ? [account.address] : []) ?? [];
  const testing = event.sandbox === true;
  const free = !testing && tier.price_kobo===0;
  const buttonLabel = free ? 'Claim free ticket' : 'Get ticket';
  const livePaystackOnSepolia = availability.livePaystackOnSepolia && !event.is_test && !testing;
  const supportedMethods = free ? [] : methods.filter(([value]) => {
    if (value === 'eth') return !livePaystackOnSepolia && Boolean(tier.eth_wei);
    return tier.price_kobo * quantity >= (value === 'card' ? 5000 : 10000);
  });
  const checkoutMethod = supportedMethods.some(([name]) => name === method) ? method : supportedMethods[0]?.[0];
  const signingRequired = !testing && checkoutMethod==='eth';
  const {addresses,recipient,wallet} = checkoutWallets(linkedAddresses,wallets,walletChoice,signingRequired);
  const methodReady = testing || (free ? availability.free : checkoutMethod === 'eth' ? availability.eth : Boolean(checkoutMethod && availability.card));
  const receiptEmail = email || user?.email?.address || '';
  const promoCode = event.promoter?.premium && checkoutMethod && checkoutMethod !== 'eth' ? promo.trim().toUpperCase() : '';

  const api = <T,>(body: object) => privateApi<T>('/api/orders',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });

  async function setupTicketWallet() {
    if (creatingWallet || linkedAddresses.length) return;
    setCreatingWallet(true);
    setError('');
    try {
      await createWallet({ createAdditional: false });
    } catch {
      setError('We couldn’t set up your ticket wallet. Please try again.');
    } finally {
      setCreatingWallet(false);
    }
  }

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!recipient || busy || !user || !methodReady || !profileComplete(profile)) return;
    setError('');
    setBusy(true);
    if (testing) {
      try {
        const result = await api<{id:string}>({action:'test',tier:tier.id,wallet:recipient});
        showTickets(result.id);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not issue the test ticket.');
      } finally { setBusy(false); }
      return;
    }
    if ((!free && !checkoutMethod) || (signingRequired && !wallet)) { setBusy(false); return; }
    const key = ['outsyd-checkout',user.id,tier.id,wallet?.address ?? recipient,free ? 'free' : checkoutMethod,quantity,...(promoCode ? [promoCode] : [])].join(':');
    try {
      const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
      sessionStorage.setItem(key,id);
      if (free) {
        const result = await api<{id:string}>({action:'claim',id,tier:tier.id,wallet:recipient,quantity});
        sessionStorage.removeItem(key);
        showTickets(result.id);
        return;
      }
      const session = await api<PaymentSession>({
        action:'reserve', id, tier:tier.id, wallet:recipient, method:checkoutMethod, quantity,
        ...(checkoutMethod === 'eth' ? {} : { email:receiptEmail,expectedPriceKobo:tier.price_kobo }),
        ...(promoCode ? {promo:promoCode} : {}),
      });
      if ('url' in session) {
        sessionStorage.setItem('outsyd-return:'+id,key);
        window.location.assign(session.url);
        return;
      }
      if (!wallet || !signingRequired) throw new Error('Connect a wallet linked to this account to pay with ETH.');
      const hashKey = 'outsyd-hash:' + id;
      let hash = session.hash ?? localStorage.getItem(hashKey);
      if (!hash) {
        await wallet.switchChain(session.chainId);
        const provider = await wallet.getEthereumProvider();
        hash = await provider.request({ method:'eth_sendTransaction', params:[{
          from:wallet.address,to:session.recipient,data:session.data,value:session.value,
        }] }) as string;
        localStorage.setItem(hashKey,hash);
      }
      const result = await api<{status:string}>({ action:'verify',id,hash });
      if (result.status !== 'pending') sessionStorage.removeItem(key);
      else sessionStorage.setItem('outsyd-return:'+id,key);
      showTickets(id,result.status==='paid');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Checkout could not be completed.';
      if (message.includes('reservation has ended') || message.includes('transaction failed')) sessionStorage.removeItem(key);
      if (message.includes('ticket price changed') || message.includes('ticket tier have closed')) router.refresh();
      setError(message);
    } finally { setBusy(false); }
  }

  const walletLinksReady = accountId===refreshedAccount;
  const walletSetup = walletsReady && walletLinksReady && !linkedAddresses.length && <div className="stack">
    <p className="muted">Set up an Ethereum wallet to receive NFT tickets.</p>
    <button type="button" className="button secondary" disabled={creatingWallet || busy} onClick={setupTicketWallet}>
      {creatingWallet ? 'Setting up wallet…' : 'Set up ticket wallet'}
    </button>
  </div>;
  const buyerReady = authenticated && !profileLoading && profileComplete(profile);
  return <form className="event-checkout-form" onSubmit={pay}>
      <TicketOptions event={event} tier={tier} pricingAt={pricingAt} selectTier={selectTier}/>
      {limit > 1 ? <QuantityStepper label="Quantity" value={quantity} max={limit} disabled={busy} onChange={setQuantity}/>
        : <p className="muted">{customerLimit===1 ? 'One ticket per account.' : 'One ticket per transaction.'}</p>}
      {testing ? <p className="notice">Free test ticket. The NFT is minted on the local Ethereum test network.</p> : free ?
        <p className="notice">{methodReady ? 'No payment required.' : 'Ticket issuance is temporarily unavailable.'}</p> : checkoutMethod ? <>
      <fieldset><legend>Payment method</legend>{supportedMethods.map(([value,name]) =>
        <label className="choice" key={value}><input type="radio" name="method" value={value} checked={checkoutMethod === value} onChange={() => setMethod(value)}/>{name}</label>
      )}</fieldset>
      <p className="summary"><span>{promoCode ? 'Subtotal' : 'Total'} · {quantity} {quantity === 1 ? 'ticket' : 'tickets'}</span><strong>{checkoutMethod === 'eth' ? formatEther(BigInt(tier.eth_wei!)*BigInt(quantity))+' ETH' : money(tier.price_kobo*quantity)}</strong></p>
      {event.promoter?.premium && checkoutMethod !== 'eth' && <label className="field">Discount code
        <input value={promo} onChange={e=>setPromo(e.target.value)} maxLength={20} pattern="[A-Za-z0-9_\-]{3,20}" autoComplete="off" disabled={busy}/>
        {promoCode && <span className="muted">Paystack will show the discounted total before you pay.</span>}
      </label>}
      {!methodReady && <p className="notice" role="status">Payment is currently unavailable for this method.</p>}
      {checkoutMethod !== 'eth' && methodReady && !availability.liveCard && <p className="muted">Paystack test mode uses a test card.</p>}
      </> : <p className="notice">Payment is unavailable for this tier.</p>}
      {buyerReady && <>
        {walletSetup}
        <label className="field">Wallet receiving the NFT<select value={recipient ?? ''} onChange={(e) => setWalletChoice(e.target.value)} disabled={busy || !addresses.length}>
          {!recipient && <option value="">{walletsReady && walletLinksReady ? (signingRequired ? 'No linked wallet connected' : 'No linked Ethereum wallet') : 'Preparing your wallet…'}</option>}
          {addresses.map(address=><option key={address}>{address}</option>)}
        </select></label>
        {signingRequired && walletsReady && walletLinksReady && linkedAddresses.length>0 && !recipient && <div className="stack">
          <p className="muted">Connect a wallet linked to your account to approve the ETH payment.</p>
          <button type="button" className="button secondary" onClick={()=>connectWallet()}>Connect wallet</button>
        </div>}
        {!testing && !signingRequired && recipient && <p className="muted">This wallet is linked to your Outsyd account.</p>}
        {!testing && checkoutMethod && checkoutMethod !== 'eth' && <label className="field">Email for receipt
          <input autoComplete="email" type="email" required value={receiptEmail} onChange={(e) => setEmail(e.target.value)}/>
        </label>}
        {!testing && <p className="muted">{free ? `Tickets are issued to this wallet on ${chain.name}.`
          : `Tickets are issued to this wallet on ${chain.name} after your payment is verified.`}</p>}
      </>}
      <div className="event-checkout-actions"><span className="event-mobile-save">{mobileSave}</span>
      {!ready || (authenticated && profileLoading) ? <button type="button" className="button primary" aria-busy="true" disabled>{buttonLabel}</button>
        : !authenticated ? <button type="button" className="button primary" onClick={()=>requestSignIn(quantity)}>{buttonLabel}</button>
        : !buyerReady ? <Link className="button primary" href={withReturnPath('/onboarding',eventHref(event.slug,tier.id,quantity,backHref))}>Complete profile</Link>
        : <button type="submit" className="button primary" disabled={busy || !recipient || !methodReady}>
          {busy ? (testing || free ? 'Issuing ticket…' : 'Opening checkout…') : buttonLabel}
        </button>}
      </div>
      {error && <p role="alert" className="danger">{error}</p>}
    </form>;
}
