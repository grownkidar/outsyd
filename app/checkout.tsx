'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useCreateWallet, usePrivy, useWallets } from '@privy-io/react-auth';
import { formatEther } from 'viem';
import { eventHref,money,type CheckoutAvailability,type Event,type Tier } from '@/lib/catalog';
import { profileComplete } from '@/lib/profile';
import { withReturnPath } from './return-path';
import { chain, useAccount } from './account';

const methods = [['card','Debit card'], ['bank_transfer','Bank transfer'], ['eth','Ethereum (ETH)']] as const;
type Method = typeof methods[number][0];
type PaymentSession =
  | { id: string; url: string }
  | { id: string; chainId: number; recipient: string; data: string; value: string; hash: string | null };

export function TicketOptions({event,tier,selectTier}:{
  event:Event;tier:Tier;selectTier:(id:string)=>void;
}) {
  return <fieldset className="event-tier-options">
    <legend>Ticket type</legend>
    {event.ticket_types.map((item)=><label className="choice event-tier" key={item.id}>
      <input type="radio" name="ticket-type" value={item.id} checked={item.id === tier.id} onChange={()=>selectTier(item.id)}/>
      <strong>{item.name}</strong><span>{event.sandbox ? 'Free' : money(item.price_kobo)}</span>
    </label>)}
  </fieldset>;
}

export default function Checkout({event,tier,selectTier,availability,requestSignIn,showTickets,mobileSave,initialQuantity,backHref}: {
  event:Event;tier:Tier;selectTier:(id:string)=>void;availability:CheckoutAvailability;
  requestSignIn:(quantity:number)=>void;showTickets:(id:string)=>void;mobileSave:ReactNode;initialQuantity:number;backHref:string;
}) {
  const { authenticated, ready, user } = usePrivy();
  const { profile, profileLoading, api: privateApi } = useAccount();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const [creatingWallet,setCreatingWallet] = useState(false);
  const [walletChoice,setWalletChoice] = useState('');
  const [method,setMethod] = useState<Method>('card');
  const [email,setEmail] = useState('');
  const [promo,setPromo] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [acceptTestnetTicket,setAcceptTestnetTicket] = useState(false);
  const limit = event.sandbox ? 1 : event.max_tickets_per_user ?? 1;
  const [quantity,setQuantity] = useState(Math.min(initialQuantity,limit));

  const linkedAddresses = user?.linkedAccounts.flatMap((account) =>
    account.type === 'wallet' && account.chainType === 'ethereum' ? [account.address] : []) ?? [];
  const walletsForCheckout = wallets.filter((wallet) => linkedAddresses.some((address) =>
    address.toLowerCase() === wallet.address.toLowerCase()));
  const wallet = walletsForCheckout.find((item) => item.address === walletChoice) ?? walletsForCheckout[0];
  const testing = event.sandbox === true;
  const livePaystackOnSepolia = availability.livePaystackOnSepolia && !event.is_test && !testing;
  const recipient = wallet?.address ?? (testing ? linkedAddresses[0] : undefined);
  const supportedMethods = methods.filter(([value]) => {
    if (value === 'eth') return !livePaystackOnSepolia && Boolean(tier.eth_wei);
    return tier.price_kobo * quantity >= (value === 'card' ? 5000 : 10000);
  });
  const checkoutMethod = supportedMethods.some(([name]) => name === method) ? method : supportedMethods[0]?.[0];
  const methodReady = testing || (checkoutMethod === 'eth' ? availability.eth : Boolean(checkoutMethod && availability.card));
  const receiptEmail = email || user?.email?.address || '';
  const promoCode = event.promoter?.premium && checkoutMethod !== 'eth' ? promo.trim().toUpperCase() : '';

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
    if (!recipient || busy || !user || !methodReady || !profileComplete(profile) || (livePaystackOnSepolia && !acceptTestnetTicket)) return;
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
    if (!wallet || !checkoutMethod) { setBusy(false); return; }
    const key = ['outsyd-checkout',user.id,tier.id,wallet.address,checkoutMethod,quantity,...(promoCode ? [promoCode] : [])].join(':');
    const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
    sessionStorage.setItem(key,id);
    try {
      const session = await api<PaymentSession>({
        action:'reserve', id, tier:tier.id, wallet:wallet.address, method:checkoutMethod, quantity,
        ...(livePaystackOnSepolia ? {acceptTestnetTicket} : {}),
        ...(checkoutMethod === 'eth' ? {} : { email:receiptEmail }),
        ...(promoCode ? {promo:promoCode} : {}),
      });
      if ('url' in session) {
        sessionStorage.setItem('outsyd-return:'+id,key);
        window.location.assign(session.url);
        return;
      }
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
      showTickets(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Checkout could not be completed.';
      if (message.includes('reservation has ended') || message.includes('transaction failed')) sessionStorage.removeItem(key);
      setError(message);
    } finally { setBusy(false); }
  }

  const walletSetup = walletsReady && !linkedAddresses.length && <div className="stack">
    <p className="muted">Set up an Ethereum wallet to receive NFT tickets.</p>
    <button type="button" className="button secondary" disabled={creatingWallet || busy} onClick={setupTicketWallet}>
      {creatingWallet ? 'Setting up wallet…' : 'Set up ticket wallet'}
    </button>
  </div>;
  const buyerReady = authenticated && !profileLoading && profileComplete(profile);
  return <form className="event-checkout-form" onSubmit={pay}>
      <TicketOptions event={event} tier={tier} selectTier={selectTier}/>
      {limit > 1 ? <label className="field event-quantity">Quantity<select value={quantity} disabled={busy} onChange={(e)=>setQuantity(Number(e.target.value))}>
        {Array.from({length:limit},(_,index)=><option key={index+1} value={index+1}>{index+1}</option>)}
      </select></label> : <p className="muted">One ticket per account.</p>}
      {testing ? <p className="notice">Free test ticket. The NFT is minted on the local Ethereum test network.</p> : checkoutMethod ? <>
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
      {livePaystackOnSepolia && <label className="choice">
        <input type="checkbox" checked={acceptTestnetTicket} onChange={event=>setAcceptTestnetTicket(event.target.checked)} required/>
        I understand this charges real naira and issues the NFT on Base Sepolia, a test network.
      </label>}
      </> : <p className="notice">Payment is unavailable for this tier.</p>}
      {buyerReady && <>
        {walletSetup}
        <label className="field">Wallet receiving the NFT<select value={recipient ?? ''} onChange={(e) => setWalletChoice(e.target.value)}>
          {!recipient && <option value="">{walletsReady ? 'No connected Ethereum wallet' : 'Preparing your wallet…'}</option>}
          {testing && !walletsForCheckout.length && recipient && <option>{recipient}</option>}
          {walletsForCheckout.map((item) => <option key={item.address}>{item.address}</option>)}
        </select></label>
        {!testing && checkoutMethod && checkoutMethod !== 'eth' && <label className="field">Email for receipt
          <input autoComplete="email" type="email" required value={receiptEmail} onChange={(e) => setEmail(e.target.value)}/>
        </label>}
        {!testing && <p className="muted">Tickets are issued to this wallet on {chain.name} after your payment is verified.</p>}
      </>}
      <div className="event-checkout-actions"><span className="event-mobile-save">{mobileSave}</span>
      {!ready || (authenticated && profileLoading) ? <button type="button" className="button primary" aria-busy="true" disabled>Get ticket</button>
        : !authenticated ? <button type="button" className="button primary" onClick={()=>requestSignIn(quantity)}>Get ticket</button>
        : !buyerReady ? <Link className="button primary" href={withReturnPath('/onboarding',eventHref(event.slug,tier.id,quantity,backHref))}>Complete profile</Link>
        : <button type="submit" className="button primary" disabled={busy || !recipient || !methodReady || (livePaystackOnSepolia && !acceptTestnetTicket)}>
          {busy ? (testing ? 'Issuing ticket…' : 'Opening checkout…') : 'Get ticket'}
        </button>}
      </div>
      {error && <p role="alert" className="danger">{error}</p>}
    </form>;
}
