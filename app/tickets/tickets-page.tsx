'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, QrCode } from 'lucide-react';
import { discoverHref,eventDate,eventHref,ticketLocationLabel } from '@/lib/catalog';
import { ticketChain,ticketExplorer } from '@/lib/ticket-chains';
import { ticketCountdownStart, ticketMatches, ticketStatus, type TicketHistoryPage, type TicketOrder, type TicketTab } from '@/lib/ticket-view';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { EventCountdown } from '../event-countdown';
import { OutsydBrandIcon } from '../outsyd-brand-icon';
import { PageAccess } from '../page-access';
import { PageSkeleton } from '../page-skeleton';
import { WorkspacePage } from '../workspace-page';
import { Collectibles } from './collectibles';
import { TransferTicket } from './transfer-ticket';

const tabs = [
  ['tickets','Tickets'], ['collectibles','Collectibles'], ['history','History'],
] as const;
const emptyMessages = {
  tickets:'Your active tickets for upcoming and ongoing events will appear here.',
  history:'Tickets you’ve activated or transferred will appear here.',
};

function ticketHref(tab:TicketTab, id?:string, transfer = false) {
  const params = new URLSearchParams();
  if (tab !== 'tickets') params.set('tab',tab);
  if (id) params.set('ticket',id);
  if (transfer) params.set('transfer','1');
  return '/tickets' + (params.size ? '?' + params.toString() : '');
}

type Props = {tab:TicketTab;selectedTicket?:string;reference?:string;transfer:boolean;available:boolean;hosted:boolean};

export function TicketsPage(props: Props) {
  const {accountId} = useAccount();
  const {tab,selectedTicket,reference,transfer} = props;
  const returnQuery = new URLSearchParams();
  if (tab !== 'tickets') returnQuery.set('tab',tab);
  if (selectedTicket) returnQuery.set('ticket',selectedTicket);
  if (reference) returnQuery.set('reference',reference);
  if (transfer) returnQuery.set('transfer','1');
  return <WorkspacePage page="tickets" title={transfer ? 'Transfer Ticket' : 'My Ticket'} backHref={selectedTicket ? ticketHref(tab,transfer ? selectedTicket : undefined) : undefined}
    backLabel={selectedTicket ? 'My tickets' : 'Home'} variant={transfer ? 'transfer' : undefined}>
    <PageAccess page="tickets" returnQuery={returnQuery.toString()}>
      <TicketCollection key={accountId} {...props}/>
    </PageAccess>
  </WorkspacePage>;
}

function TicketCollection({tab,selectedTicket,reference,transfer,available,hosted}: Props) {
  const router = useRouter();
  const {api} = useAccount();
  const {pending,unseenTickets,refresh} = useActivity();
  const [orders,setOrders] = useState<TicketOrder[] | null>(null);
  const [loadedUrl,setLoadedUrl] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [paymentReviews,setPaymentReviews] = useState<{id:string;title:string;status:string}[]>([]);
  const [reload,setReload] = useState(0);
  const [now,setNow] = useState(Date.now);
  const ordersUrl = selectedTicket ? '/api/orders?view=ticket&ticket='+encodeURIComponent(selectedTicket) : undefined;
  const upcoming = orders?.some((item)=>item.tickets?.minted_at && item.ticket_types?.events &&
    closeToEvent(item.ticket_types.events.starts_at,now));

  useEffect(()=>{
    if (!hosted || tab!=='tickets' || selectedTicket) return;
    const controller = new AbortController();
    api<{id:string;title:string;status:string}[]>('/api/orders?view=payments',{signal:controller.signal})
      .then(items=>{if (!controller.signal.aborted) setPaymentReviews(items);}).catch(()=>{});
    return ()=>controller.abort();
  },[api,hosted,tab,selectedTicket,reload]);

  useEffect(()=>{
    if (tab === 'collectibles') return;
    const timer = window.setInterval(()=>setNow(Date.now()),upcoming ? 1000 : 15000);
    return ()=>window.clearInterval(timer);
  },[tab,upcoming]);

  useEffect(() => {
    if (!available || !ordersUrl) return;
    const url = ordersUrl;
    const controller = new AbortController();
    let inFlight = false;
    async function load() {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const items = await api<TicketOrder[]>(url,{signal:controller.signal});
        if (!controller.signal.aborted) { setOrders(items); setLoadedUrl(url); setError(''); }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not load your tickets.');
      } finally { inFlight = false; }
    }
    void load();
    const timer = window.setInterval(load,12000);
    return () => { controller.abort(); window.clearInterval(timer); };
  },[api,available,ordersUrl,reload]);

  useEffect(()=>{
    if (!hosted || !reference) return;
    const controller = new AbortController();
    const id = reference.slice('outsyd-'.length);
    api<{status:TicketOrder['status']}>('/api/orders',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({action:'verify',id}),
    }).then(({status})=>{
      if (controller.signal.aborted) return;
      if (status !== 'pending') clearCheckout(id);
      setNotice(status === 'paid' ? '' : status === 'payment_review' ? 'Your payment is under review. Contact support if you need help.'
        : 'Your ticket will appear here once Outsyd confirms your payment.');
    }).catch(()=>{
      if (!controller.signal.aborted) setNotice('Your ticket will appear here once Outsyd confirms your payment.');
    }).finally(()=>{
      if (controller.signal.aborted) return;
      refresh();
      setReload(count=>count+1);
      router.replace(ticketHref('tickets'),{scroll:false});
    });
    return ()=>controller.abort();
  },[api,hosted,reference,refresh,router]);

  const showCollectibles = tab === 'collectibles' && !selectedTicket;
  const loadingOrders = orders===null || loadedUrl!==ordersUrl;
  const active = !loadingOrders && selectedTicket && orders.find(item=>item.id===selectedTicket && item.status==='paid');

  return <>
    {!selectedTicket && <nav className="ticket-segments" aria-label="Ticket views">
      {tabs.map(([key,label]) => {
        const count = key==='collectibles' ? pending : key==='tickets' ? unseenTickets : 0;
        return <Link key={key} href={ticketHref(key)} aria-current={tab === key ? 'page' : undefined} scroll={false}
          aria-label={count>0 ? `${label}, ${count} ${key==='collectibles' ? 'pending' : 'unseen'}` : undefined}>
          <span>{label}</span>{count>0 && <span className="pending-count" aria-hidden="true">{count>99 ? '99+' : count}</span>}
        </Link>;
      })}
    </nav>}
    {showCollectibles ? <Collectibles/> : !available ? <p className="notice">Ticket issuance is unavailable in this preview.</p> : <>
    {notice && <p className="notice" role="status">{notice}</p>}
    {!selectedTicket && tab==='tickets' && paymentReviews.length>0 && <section className="notice stack" aria-label="Payment status">
      <strong>Payment status</strong>
      {paymentReviews.map(item=><p key={item.id}>{item.title} · {item.status==='refunded' ? 'Refunded' : 'Payment under review'}{' '}
        · <TicketCopy kind="reference" value={'outsyd-'+item.id}/></p>)}
    </section>}
    {tab!=='collectibles' && <TicketEntries key={`${tab}:${reload}`} tab={tab} now={now} visible={!selectedTicket}/>}
    {selectedTicket && <>
    {error && <div className="notice stack"><p role="alert">{error}</p>
      <button type="button" className="button secondary" onClick={() => setReload((count) => count + 1)}>Try again</button></div>}
    {loadingOrders && !error && <PageSkeleton variant="ticket-detail"/>}
    {!loadingOrders && (active
      ? transfer && transferOpen(active,now) ? <TransferTicket key={active.id} order={active} onSubmitted={()=>{
          setNotice('Transfer submitted. It will complete after blockchain confirmation.');
          refresh();
          setReload(count=>count+1);
          router.replace(ticketHref(tab),{scroll:false});
        }}/>
        : transfer ? <div className="notice stack">
          <p>{active.ticket_types?.events?.ticket_transfers_allowed===false ? 'Ticket transfers are disabled for this event.' : 'This ticket is unavailable for transfer.'}</p>
          <Link className="plain" href={ticketHref(tab,active.id)}>Back to ticket</Link>
        </div> : <TicketDetail key={active.id} order={active} tab={tab} now={now}/>
      : <div className="notice stack"><p>We couldn’t find that ticket in your account.</p>
          <Link className="plain" href={ticketHref(tab)}>Back to my tickets</Link></div>)}
    </>}</>}
  </>;
}

function TicketEntries({tab,now,visible}:{tab:'tickets'|'history';now:number;visible:boolean}) {
  const {api} = useAccount();
  const [page,setPage] = useState<TicketHistoryPage | null>(null);
  const [request,setRequest] = useState<{cursor?:string}>({});
  const [completed,setCompleted] = useState<typeof request>();
  const [error,setError] = useState('');
  const loading = request!==completed;

  useEffect(()=>{
    if (!visible || !loading) return;
    const controller = new AbortController();
    const params = new URLSearchParams({view:tab==='history' ? 'history' : 'active'});
    if (request.cursor) params.set('before',request.cursor);
    api<TicketHistoryPage>('/api/orders?'+params,{signal:controller.signal}).then((next)=>{
      if (controller.signal.aborted) return;
      setPage((current)=>{
        if (!current || !request.cursor) return next;
        const known = new Set(current.orders.map(order=>order.id));
        return {orders:[...current.orders,...next.orders.filter(order=>!known.has(order.id))],nextCursor:next.nextCursor};
      });
    }).catch((cause)=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load your tickets.');
    }).finally(()=>{
      if (!controller.signal.aborted) setCompleted(request);
    });
    return ()=>controller.abort();
  },[api,loading,request,tab,visible]);

  useEffect(()=>{
    if (tab!=='tickets' || !visible || loading || error || request.cursor) return;
    const timer = window.setTimeout(()=>setRequest({}),12000);
    return ()=>window.clearTimeout(timer);
  },[tab,visible,loading,error,request]);

  function load(cursor?:string) {
    setError('');
    setRequest({cursor});
  }

  if (!visible) return null;
  if (!page && loading) return <PageSkeleton variant="tickets"/>;
  const rows = page?.orders.filter(order=>ticketMatches(order,tab,now)) ?? [];
  return <section className="stack" aria-label={tab==='history' ? 'Ticket history' : 'Active tickets'} aria-busy={loading}>
    {rows.length ? <ul className="ticket-list">
      {rows.map(order=><li key={order.id}><TicketCard order={order} tab={tab} now={now}/></li>)}
    </ul> : page && !page.nextCursor && <div className="ticket-empty">
      <OutsydBrandIcon name="ticket" size={28}/><p>{emptyMessages[tab]}</p>
      <Link className="button secondary" href={discoverHref()}>Explore events</Link>
    </div>}
    {error && <p className="notice" role="alert">{error}</p>}
    {(error || page?.nextCursor) && <div className="actions">
      <button type="button" className="button secondary" disabled={loading} onClick={()=>load(error ? request.cursor : page?.nextCursor ?? undefined)}>
        {loading ? 'Loading tickets…' : error ? 'Try again' : tab==='history' ? 'Load older tickets' : 'Load more tickets'}
      </button>
    </div>}
  </section>;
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

function transferOpen(order:TicketOrder,now:number) {
  return Boolean(order.tickets?.minted_at && !order.tickets.revoked_at && !order.transfer_pending && !order.sent_transfer && !order.activated_at && order.ticket_types?.events
    && order.ticket_types.events.ticket_transfers_allowed!==false && Date.parse(order.ticket_types.events.starts_at) > now);
}

function TicketCard({order,tab,now}: {order:TicketOrder;tab:TicketTab;now:number}) {
  const event = order.ticket_types?.events;
  const eventLink = event?.slug && eventHref(event.slug,undefined,1,ticketHref(tab));
  const canTransfer = transferOpen(order,now);
  const countdownStart = ticketCountdownStart(order);
  const owned = Boolean(order.tickets?.minted_at && !order.tickets.revoked_at && !order.sent_transfer);
  const status = ticketStatus(order);
  const label = tab==='history' && status==='Refunded' ? (order.sent_transfer ? 'Transferred · Refunded' : 'Activated · Refunded') : status;
  return <div className="ticket-list-entry"><Link className="ticket-list-card" data-owned={owned} href={ticketHref(tab,order.id)}>
    <span className="ticket-thumbnail">
      {event?.image_url ? <img src={event.image_url} alt="" loading="lazy"/> : <OutsydBrandIcon name="ticket" size={28}/>}
    </span>
    <span className="ticket-list-info">
      <strong>{event?.title ?? 'Outsyd ticket'}</strong>
      {event && <><span>{eventDate(event.starts_at)}</span><span>{ticketLocationLabel(order)}</span></>}
      {countdownStart && <EventCountdown startsAt={countdownStart}/>}
    </span>
    <span className="ticket-list-meta">
      {order.ticket_types?.name && <span className="ticket-tier">{order.ticket_types.name}</span>}
      {!order.tickets && (order.quantity ?? 1) > 1 && <span>{order.quantity} tickets</span>}
      <span className={owned ? 'ticket-owned' : 'muted'}>{label}{owned && <Check size={14} aria-hidden="true"/>}</span>
    </span>
  </Link>{canTransfer && <Link className="plain ticket-card-transfer" href={ticketHref(tab,order.id,true)}>Transfer ticket</Link>}
    {eventLink && <Link className="plain ticket-card-transfer" href={eventLink}>View event</Link>}
  </div>;
}

function TicketDetail({order,tab,now}: {order:TicketOrder;tab:TicketTab;now:number}) {
  const {api} = useAccount();
  const {update} = useActivity();
  const viewedReceipt = useRef<string|undefined>(undefined);
  const event = order.ticket_types?.events;
  const countdownStart = ticketCountdownStart(order);
  const nft = order.tickets;
  const explorer = nft && ticketExplorer(nft.chain_id,nft.contract_address,nft.token_id);
  const sent = order.sent_transfer;
  const reference = 'outsyd-'+(sent?.ticket_id ?? order.id);
  const activated = order.activated_at;
  const owned = Boolean(nft?.minted_at && !nft.revoked_at && !order.transfer_pending && !sent);
  const canEnter = owned && !activated;
  const explorerBase = nft && ticketChain(nft.chain_id)?.blockExplorers.default.url;
  const [code,setCode] = useState('');
  const [entry,setEntry] = useState<{code:string;expiresAt:number}|null>(null);
  const [qrBusy,setQrBusy] = useState(false);
  const [qrError,setQrError] = useState('');

  useEffect(()=>{
    const id = order.unseen_receipt;
    if (!id || viewedReceipt.current===id) return;
    viewedReceipt.current=id;
    void update({action:'view-ticket',id,ticketId:order.id}).catch(()=>{
      if (viewedReceipt.current===id) viewedReceipt.current=undefined;
    });
  },[order,update]);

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

  return <div className="ticket-detail">
    {!code && countdownStart && <EventCountdown startsAt={countdownStart} showLabel/>}
    <article className="ticket-stub">
      {event?.image_url && <img className="ticket-detail-photo" src={event.image_url} alt=""/>}
      <div className="ticket-stub-paper">
        <span className="ticket-tier">{order.ticket_types?.name ?? 'Admission'}</span>
        <h2>{event?.title ?? 'Outsyd ticket'}</h2>
        <dl>
          {event && <>
            <div><dt>Date and time</dt><dd>{eventDate(event.starts_at,true)} WAT</dd></div>
            <div><dt>Venue</dt><dd>{ticketLocationLabel(order)}</dd></div>
          </>}
          <div className="ticket-reference-field">
            <dt>Ticket reference</dt>
            <dd><TicketCopy kind="reference" value={reference}/></dd>
          </div>
          {sent && <div><dt>Transferred on</dt><dd>{eventDate(sent.confirmed_at,true)} WAT</dd></div>}
          {activated && <div><dt>Activated on</dt><dd>{eventDate(activated,true)} WAT</dd></div>}
        </dl>
        {code && canEnter && <div className="ticket-code"><img src={code} width="196" height="196" alt="QR code for this ticket"/>
          <p>{entry ? 'Entry code expires in two minutes' : 'Ticket code'}</p>
          {entry && <TicketCopy key={entry.expiresAt} kind="entry" value={entry.code}/>}
        </div>}
      </div>
    </article>
    <div className="ticket-owner">
      <OutsydBrandIcon name="payment" size={22}/>
      <div><span>{sent ? 'Transferred to' : owned ? 'Owned by' : 'Ticket wallet'}</span><strong>{order.wallet_address}</strong></div>
      <p className="ticket-owner-status">{canEnter
        ? nft?.chain_id === 31337 ? 'Verified on the local Ethereum test chain' : 'Blockchain verified'
        : ticketStatus(order)}{owned && <Check size={19} aria-hidden="true"/>}</p>
    </div>
    {event?.slug && <Link className="plain ticket-explorer ticket-detail-event" href={eventHref(event.slug,undefined,1,ticketHref(tab,order.id))}>View event</Link>}
    {canEnter && <div className="ticket-actions ticket-detail-actions">
      {transferOpen(order,now) && <Link className="button secondary" href={ticketHref(tab,order.id,true)}>Transfer ticket</Link>}
      <button className="button primary" type="button" onClick={toggleCode} disabled={qrBusy}>
        <QrCode size={18} aria-hidden="true"/>{qrBusy ? 'Opening…' : code ? 'Hide QR code' : 'Show QR code'}
      </button>
    </div>}
    {order.received_transfer?.message && <p className="notice">{order.received_transfer.message}</p>}
    {sent?.tx_hash && explorerBase && <a className="plain ticket-explorer" href={`${explorerBase}/tx/${sent.tx_hash}`}
      target="_blank" rel="noreferrer">View transfer transaction <ArrowUpRight size={16} aria-hidden="true"/></a>}
    {qrError && <p role="alert" className="danger">{qrError}</p>}
    {nft?.minted_at && (nft.chain_id === 31337
      ? <details className="test-ticket-details"><summary>View test NFT</summary><p>Chain ID {nft.chain_id}</p>
        <p>Token {nft.token_id}</p><p>Contract {nft.contract_address}</p><p>Transaction {nft.mint_hash}</p></details>
      : explorer && <a className="plain ticket-explorer" href={explorer.url}
          target="_blank" rel="noreferrer">View NFT on {explorer.name} <ArrowUpRight size={16} aria-hidden="true"/></a>)}
  </div>;
}

function TicketCopy({kind,value}:{kind:'reference'|'entry';value:string}) {
  const [status,setStatus] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reference = kind==='reference';
  useEffect(()=>()=>clearTimeout(timer.current),[]);

  async function copy() {
    let message = reference ? 'Ticket reference copied' : 'Entry code copied';
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      message = reference ? 'Select the ticket reference to copy it.' : 'Could not copy the entry code.';
    }
    setStatus(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(()=>setStatus(''),5000);
  }

  return <div className={reference ? undefined : 'ticket-entry-copy'}>
    {reference ? <div className="ticket-reference"><span>{value}</span>
      <button type="button" aria-label="Copy ticket reference" className="ticket-reference-copy" onClick={copy}>
        <Copy size={16} aria-hidden="true"/>
      </button>
    </div> : <button className="plain" type="button" onClick={copy}>Copy entry code</button>}
    <p className="ticket-copy-feedback" role="status">{status}</p>
  </div>;
}
