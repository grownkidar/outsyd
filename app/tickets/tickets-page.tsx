'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Clock, QrCode, Ticket, Wallet } from 'lucide-react';
import { eventDate } from '@/lib/catalog';
import { ticketChain,ticketExplorer } from '@/lib/ticket-chains';
import { ticketMatches, ticketStatus, type TicketOrder, type TicketTab } from '@/lib/ticket-view';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { PageAccess } from '../page-access';
import { PageSkeleton } from '../page-skeleton';
import { WorkspacePage } from '../workspace-page';
import { Collectibles } from './collectibles';
import { TransferTicket } from './transfer-ticket';

const tabs = [
  ['tickets','Tickets'], ['collectibles','Collectibles'], ['history','History'],
] as const;
const emptyMessages = {
  tickets:'Your upcoming tickets will appear here.',
  history:'Tickets and orders for your current and past events will appear here.',
};

function ticketHref(tab:TicketTab, id?:string, transfer = false) {
  const params = new URLSearchParams();
  if (tab !== 'tickets') params.set('tab',tab);
  if (id) params.set('ticket',id);
  if (transfer) params.set('transfer','1');
  return '/tickets' + (params.size ? '?' + params.toString() : '');
}

type Props = {tab:TicketTab;selectedTicket?:string;reference?:string;transfer:boolean;available:boolean;live:boolean};

export function TicketsPage(props: Props) {
  const {tab,selectedTicket,reference,transfer} = props;
  const returnQuery = new URLSearchParams();
  if (tab !== 'tickets') returnQuery.set('tab',tab);
  if (selectedTicket) returnQuery.set('ticket',selectedTicket);
  if (reference) returnQuery.set('reference',reference);
  if (transfer) returnQuery.set('transfer','1');
  return <WorkspacePage page="tickets" title={transfer ? 'Transfer Ticket' : 'My Ticket'} backHref={selectedTicket ? ticketHref(tab,transfer ? selectedTicket : undefined) : '/'}
    backLabel={selectedTicket ? 'My tickets' : 'Home'} variant={transfer ? 'transfer' : undefined}>
    <PageAccess page="tickets" returnQuery={returnQuery.toString()}>
      <TicketCollection {...props}/>
    </PageAccess>
  </WorkspacePage>;
}

function TicketCollection({tab,selectedTicket,reference,transfer,available,live}: Props) {
  const router = useRouter();
  const {api} = useAccount();
  const {pending,refresh} = useActivity();
  const [orders,setOrders] = useState<TicketOrder[] | null>(null);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [checking,setChecking] = useState(false);
  const verifiedReference = useRef('');
  const [reload,setReload] = useState(0);
  const [now,setNow] = useState(Date.now);
  const upcoming = orders?.some((item)=>item.tickets?.minted_at && item.ticket_types?.events &&
    closeToEvent(item.ticket_types.events.starts_at,now));

  useEffect(()=>{
    if (tab === 'collectibles') return;
    const timer = window.setInterval(()=>setNow(Date.now()),upcoming ? 1000 : 15000);
    return ()=>window.clearInterval(timer);
  },[tab,upcoming]);

  useEffect(() => {
    if (!available || (tab === 'collectibles' && !reference && !selectedTicket)) return;
    const controller = new AbortController();
    let inFlight = false;
    async function load() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        if (live && reference && verifiedReference.current !== reference) {
          try {
            const result = await verify(reference.slice(7),undefined,controller.signal);
            if (controller.signal.aborted) return;
            if (result.status !== 'pending') clearCheckout(reference.slice(7));
            verifiedReference.current = reference;
            refresh();
            router.replace(ticketHref(tab,reference.slice(7)),{scroll:false});
          } catch {
            if (!controller.signal.aborted) setNotice('Payment confirmation is still pending. Check again shortly.');
          }
        }
        const items = await api<TicketOrder[]>('/api/orders',{signal:controller.signal});
        if (!controller.signal.aborted) { setOrders(items); setError(''); }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not load your tickets.');
      } finally { inFlight = false; }
    }
    void load();
    const timer = window.setInterval(load,12000);
    return () => { controller.abort(); window.clearInterval(timer); };
  },[api,available,live,reference,refresh,reload,router,selectedTicket,tab]);

  function verify(id: string, hash?: string, signal?: AbortSignal) {
    return api<{status:string}>('/api/orders',{
      method:'POST',headers:{'Content-Type':'application/json'},signal,
      body:JSON.stringify({action:'verify',id,...(hash ? {hash} : {})}),
    });
  }

  async function refreshPayment(order: TicketOrder) {
    if (checking) return;
    setChecking(true);
    setNotice('');
    setError('');
    try {
      const hash = order.method === 'eth' ? localStorage.getItem('outsyd-hash:' + order.id) : null;
      const result = await verify(order.id,hash ?? undefined);
      if (result.status !== 'pending') clearCheckout(order.id);
      setOrders(await api<TicketOrder[]>('/api/orders'));
      refresh();
      setNotice(result.status === 'pending' ? 'Payment is awaiting confirmation.'
        : result.status === 'paid' ? 'Payment confirmed.' : 'Payment is under review.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not refresh this payment.');
    } finally { setChecking(false); }
  }

  const showCollectibles = tab === 'collectibles' && !selectedTicket;
  const rows = orders?.filter((item) => ticketMatches(item,tab)) ?? [];
  const active = selectedTicket && orders?.find((item) => item.id === selectedTicket);

  return <>
    {!selectedTicket && <nav className="ticket-segments" aria-label="Ticket views">
      {tabs.map(([key,label]) => <Link key={key} href={ticketHref(key)} aria-current={tab === key ? 'page' : undefined} scroll={false}
        aria-label={key === 'collectibles' && pending > 0 ? `Collectibles, ${pending} pending` : undefined}>
        {label}{key === 'collectibles' && pending > 0 && <span className="pending-count" aria-hidden="true">{pending}</span>}
      </Link>)}
    </nav>}
    {!selectedTicket && tab === 'tickets' && live && <Link href="/tickets/wallet" className="plain">View tickets in your Base wallet</Link>}
    {showCollectibles ? <Collectibles/> : !available ? <p className="notice">Ticket issuance is unavailable in this preview.</p> : <>
    {error && <div className="notice stack"><p role="alert">{error}</p>
      <button type="button" className="button secondary" onClick={() => setReload((count) => count + 1)}>Try again</button></div>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {!orders && !error && <PageSkeleton variant={selectedTicket ? 'ticket-detail' : 'tickets'}/>}
    {orders && selectedTicket && (active
      ? transfer && !active.sent_transfer ? <TransferTicket key={active.id} order={active} onSubmitted={()=>{
          setNotice('Transfer submitted. It will complete after blockchain confirmation.');
          refresh();
          router.replace(ticketHref(tab),{scroll:false});
        }}/>
        : <TicketDetail key={active.id} order={active} checking={checking} refreshPayment={() => refreshPayment(active)} tab={tab} now={now}/>
      : <div className="notice stack"><p>We couldn’t find that ticket in your account.</p>
          <Link className="plain" href={ticketHref(tab)}>Back to my tickets</Link></div>)}
    {orders && !selectedTicket && (rows.length
      ? <ul className="ticket-list">
        {rows.map((item) => <li key={item.id}><TicketCard order={item} tab={tab} now={now}/></li>)}
      </ul>
      : <div className="ticket-empty">
          <Ticket size={28} aria-hidden="true"/><p>{emptyMessages[tab === 'history' ? 'history' : 'tickets']}</p>
          <Link className="button secondary" href="/?tab=discover">Explore events</Link>
        </div>)}</>}
  </>;
}

function clearCheckout(id:string) {
  const marker = 'outsyd-return:'+id;
  const key = sessionStorage.getItem(marker);
  if (key) sessionStorage.removeItem(key);
  sessionStorage.removeItem(marker);
}

function closeToEvent(start:string,now:number) {
  const left = Date.parse(start)-now;
  return left > 0 && left <= 3*86400000;
}

function TicketCountdown({startsAt,now}:{startsAt:string;now:number}) {
  if (!closeToEvent(startsAt,now)) return null;
  const seconds = Math.ceil((Date.parse(startsAt)-now)/1000);
  const days = Math.floor(seconds/86400);
  const parts = [Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60];
  return <span className="ticket-countdown" role="timer" aria-label={`Event starts in ${days} days, ${parts[0]} hours, ${parts[1]} minutes and ${parts[2]} seconds`}>
    <Clock size={15} aria-hidden="true"/><span aria-hidden="true">{days > 0 ? `${days}d ` : ''}{parts.map((value)=>String(value).padStart(2,'0')).join(':')}</span>
  </span>;
}

function transferOpen(order:TicketOrder,now:number) {
  return Boolean(order.tickets?.minted_at && !order.transfer_pending && !order.sent_transfer && order.ticket_types?.events
    && Date.parse(order.ticket_types.events.starts_at) > now);
}

function TicketCard({order,tab,now}: {order:TicketOrder;tab:TicketTab;now:number}) {
  const event = order.ticket_types?.events;
  const owned = Boolean(order.tickets?.minted_at && !order.sent_transfer);
  return <div className="ticket-list-entry"><Link className="ticket-list-card" data-owned={owned} href={ticketHref(tab,order.id)}>
    <span className="ticket-thumbnail">
      {event?.image_url ? <img src={event.image_url} alt="" loading="lazy"/> : <Ticket size={28} aria-hidden="true"/>}
    </span>
    <span className="ticket-list-info">
      <strong>{event?.title ?? 'Outsyd ticket'}</strong>
      {event && <><span>{eventDate(event.starts_at)}</span><span>{event.venue}, {event.city}</span></>}
      {owned && event && <TicketCountdown startsAt={event.starts_at} now={now}/>}
    </span>
    <span className="ticket-list-meta">
      {order.ticket_types?.name && <span className="ticket-tier">{order.ticket_types.name}</span>}
      {!order.tickets && (order.quantity ?? 1) > 1 && <span>{order.quantity} tickets</span>}
      <span className={owned ? 'ticket-owned' : 'muted'}>{ticketStatus(order)}{owned && <Check size={14} aria-hidden="true"/>}</span>
    </span>
  </Link>{transferOpen(order,now) && <Link className="plain ticket-card-transfer" href={ticketHref(tab,order.id,true)}>Transfer ticket</Link>}</div>;
}

function TicketDetail({order,checking,refreshPayment,tab,now}: {order:TicketOrder;checking:boolean;refreshPayment:() => void;tab:TicketTab;now:number}) {
  const {api} = useAccount();
  const event = order.ticket_types?.events;
  const nft = order.tickets;
  const explorer = nft && ticketExplorer(nft.chain_id,nft.contract_address,nft.token_id);
  const sent = order.sent_transfer;
  const owned = Boolean(nft?.minted_at && !order.transfer_pending && !sent);
  const explorerBase = nft && ticketChain(nft.chain_id)?.blockExplorers.default.url;
  const expired = Date.parse(order.expires_at) <= Date.now();
  const [code,setCode] = useState('');
  const [entry,setEntry] = useState<{code:string;expiresAt:number}|null>(null);
  const [qrBusy,setQrBusy] = useState(false);
  const [qrError,setQrError] = useState('');
  const [copyStatus,setCopyStatus] = useState('');

  useEffect(()=>{
    if (!entry) return;
    const timer = setTimeout(()=>{setCode('');setEntry(null);},Math.max(0,entry.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[entry]);

  async function toggleCode() {
    if (code) { setCode('');setEntry(null);return; }
    setQrBusy(true);
    setQrError('');
    try {
      const [qr,signed] = await Promise.all([import('qrcode'),order.method==='test' ? null :
        api<{code:string;expiresAt:number}>('/api/orders?view=entry&ticket='+encodeURIComponent(order.id))]);
      setCode(await qr.toDataURL(signed?.code ?? 'outsyd-'+order.id,{width:248,margin:3,errorCorrectionLevel:'M'}));
      setEntry(signed);
    } catch (cause) {
      setQrError(cause instanceof Error ? cause.message : 'Could not display the QR code.');
    } finally { setQrBusy(false); }
  }

  async function copyReference() {
    try {
      await navigator.clipboard.writeText('outsyd-'+order.id);
      setCopyStatus('Order reference copied.');
    } catch {
      setCopyStatus('You can select and copy the order reference above.');
    }
  }

  return <div className="ticket-detail">
    {!code && owned && event && <TicketCountdown startsAt={event.starts_at} now={now}/>}
    <article className="ticket-stub">
      {event?.image_url && <img className="ticket-detail-photo" src={event.image_url} alt=""/>}
      <div className="ticket-stub-paper">
        <span className="ticket-tier">{order.ticket_types?.name ?? 'Admission'}</span>
        <h2>{event?.title ?? 'Outsyd ticket'}</h2>
        <dl>
          {event && <>
            <div><dt>Date and time</dt><dd>{eventDate(event.starts_at,true)} WAT</dd></div>
            <div><dt>Venue</dt><dd>{event.venue}, {event.city}</dd></div>
          </>}
          <div><dt>Ticket reference</dt><dd className="ticket-reference">outsyd-{sent?.ticket_id ?? order.id}</dd></div>
          {sent && <div><dt>Transferred on</dt><dd>{eventDate(sent.confirmed_at,true)} WAT</dd></div>}
        </dl>
        {code && owned && <div className="ticket-code"><img src={code} width="196" height="196" alt="QR code for this ticket"/>
          <p>{entry ? 'Entry code expires in two minutes' : 'Ticket code'}</p>
          {entry && <button className="plain" type="button" onClick={()=>void navigator.clipboard.writeText(entry.code)
            .then(()=>setCopyStatus('Entry code copied.')).catch(()=>setCopyStatus('Could not copy the entry code.'))}>Copy entry code</button>}
        </div>}
      </div>
    </article>
    <div className="ticket-owner">
      <Wallet size={22} aria-hidden="true"/>
      <div><span>{sent ? 'Transferred to' : owned ? 'Owned by' : 'Ticket wallet'}</span><strong>{order.wallet_address}</strong></div>
      {owned && <Check size={21} aria-hidden="true"/>}
    </div>
    <p className={owned ? 'ticket-owned' : 'muted'}>{owned
      ? nft?.chain_id === 31337 ? 'Verified on the local Ethereum test chain' : 'Blockchain verified'
      : ticketStatus(order)}</p>
    {owned && <div className="ticket-actions">
      {transferOpen(order,now) && <Link className="button secondary" href={ticketHref(tab,order.id,true)}>Transfer ticket</Link>}
      <button className="button primary" type="button" onClick={toggleCode} disabled={qrBusy}>
        <QrCode size={18} aria-hidden="true"/>{qrBusy ? 'Opening…' : code ? 'Hide QR code' : 'Show QR code'}
      </button>
    </div>}
    {owned && <button className="plain ticket-explorer" type="button" onClick={copyReference}>Copy ticket reference</button>}
    {order.received_transfer?.message && <p className="notice">{order.received_transfer.message}</p>}
    {sent?.tx_hash && explorerBase && <a className="plain ticket-explorer" href={`${explorerBase}/tx/${sent.tx_hash}`}
      target="_blank" rel="noreferrer">View transfer transaction <ArrowUpRight size={16} aria-hidden="true"/></a>}
    {copyStatus && <p role="status" className="muted">{copyStatus}</p>}
    {qrError && <p role="alert" className="danger">{qrError}</p>}
    {nft?.minted_at && (nft.chain_id === 31337
      ? <details className="test-ticket-details"><summary>View test NFT</summary><p>Chain ID {nft.chain_id}</p>
        <p>Token {nft.token_id}</p><p>Contract {nft.contract_address}</p><p>Transaction {nft.mint_hash}</p></details>
      : explorer && <a className="plain ticket-explorer" href={explorer.url}
          target="_blank" rel="noreferrer">View NFT on {explorer.name} <ArrowUpRight size={16} aria-hidden="true"/></a>)}
    {order.status === 'pending' && <div className="ticket-actions">
      {order.checkout_url && !expired && <a className="button primary" href={order.checkout_url}>Resume checkout <ArrowUpRight size={16} aria-hidden="true"/></a>}
      <button className="button secondary" type="button" disabled={checking} onClick={refreshPayment}>{checking ? 'Checking…' : 'Check payment'}</button>
    </div>}
  </div>;
}
