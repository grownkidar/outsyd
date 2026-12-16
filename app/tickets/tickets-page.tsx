'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, QrCode, Ticket, Wallet } from 'lucide-react';
import { eventDate,eventHref,ticketLocationLabel } from '@/lib/catalog';
import { ticketChain,ticketExplorer } from '@/lib/ticket-chains';
import { ticketCountdownStart, ticketMatches, ticketStatus, type TicketHistoryPage, type TicketOrder, type TicketTab } from '@/lib/ticket-view';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { EventCountdown } from '../event-countdown';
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
  const {accountId} = useAccount();
  const {tab,selectedTicket,reference,transfer} = props;
  const returnQuery = new URLSearchParams();
  if (tab !== 'tickets') returnQuery.set('tab',tab);
  if (selectedTicket) returnQuery.set('ticket',selectedTicket);
  if (reference) returnQuery.set('reference',reference);
  if (transfer) returnQuery.set('transfer','1');
  return <WorkspacePage page="tickets" title={transfer ? 'Transfer Ticket' : 'My Ticket'} backHref={selectedTicket ? ticketHref(tab,transfer ? selectedTicket : undefined) : '/'}
    backLabel={selectedTicket ? 'My tickets' : 'Home'} variant={transfer ? 'transfer' : undefined}>
    <PageAccess page="tickets" returnQuery={returnQuery.toString()}>
      <TicketCollection key={accountId} {...props}/>
    </PageAccess>
  </WorkspacePage>;
}

function TicketCollection({tab,selectedTicket,reference,transfer,available,live}: Props) {
  const router = useRouter();
  const {api} = useAccount();
  const {pending,unseenTickets,refresh} = useActivity();
  const [orders,setOrders] = useState<TicketOrder[] | null>(null);
  const [loadedUrl,setLoadedUrl] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [checking,setChecking] = useState(false);
  const verifiedReference = useRef('');
  const [reload,setReload] = useState(0);
  const [now,setNow] = useState(Date.now);
  const showTicketList = tab !== 'collectibles' && !selectedTicket && !reference;
  const ordersUrl = selectedTicket ? '/api/orders?view=ticket&ticket='+encodeURIComponent(selectedTicket) : '/api/orders';
  const upcoming = orders?.some((item)=>item.tickets?.minted_at && item.ticket_types?.events &&
    closeToEvent(item.ticket_types.events.starts_at,now));

  useEffect(()=>{
    if (tab === 'collectibles') return;
    const timer = window.setInterval(()=>setNow(Date.now()),upcoming ? 1000 : 15000);
    return ()=>window.clearInterval(timer);
  },[tab,upcoming]);

  useEffect(() => {
    if (!available || showTicketList || (tab === 'collectibles' && !reference && !selectedTicket)) return;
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
        const items = await api<TicketOrder[]>(ordersUrl,{signal:controller.signal});
        if (!controller.signal.aborted) { setOrders(items); setLoadedUrl(ordersUrl); setError(''); }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not load your tickets.');
      } finally { inFlight = false; }
    }
    void load();
    const timer = window.setInterval(load,12000);
    return () => { controller.abort(); window.clearInterval(timer); };
  },[api,available,live,ordersUrl,reference,refresh,reload,router,selectedTicket,showTicketList,tab]);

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
      setOrders(await api<TicketOrder[]>(ordersUrl));
      setLoadedUrl(ordersUrl);
      refresh();
      setNotice(result.status === 'pending' ? 'Payment is awaiting confirmation.'
        : result.status === 'paid' ? 'Payment confirmed.' : 'Payment is under review.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not refresh this payment.');
    } finally { setChecking(false); }
  }

  const showCollectibles = tab === 'collectibles' && !selectedTicket;
  const loadingOrders = orders===null || loadedUrl!==ordersUrl;
  const rows = loadingOrders ? [] : orders.filter((item) => ticketMatches(item,tab));
  const active = !loadingOrders && selectedTicket && orders.find((item) => item.id === selectedTicket);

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
    {tab!=='collectibles' && <TicketEntries key={`${tab}:${reload}`} tab={tab} now={now} visible={showTicketList}/>}
    {!showTicketList && <>
    {error && <div className="notice stack"><p role="alert">{error}</p>
      <button type="button" className="button secondary" onClick={() => setReload((count) => count + 1)}>Try again</button></div>}
    {loadingOrders && !error && <PageSkeleton variant={selectedTicket ? 'ticket-detail' : 'tickets'}/>}
    {!loadingOrders && selectedTicket && (active
      ? transfer && transferOpen(active,now) ? <TransferTicket key={active.id} order={active} onSubmitted={()=>{
          setNotice('Transfer submitted. It will complete after blockchain confirmation.');
          refresh();
          setReload(count=>count+1);
          router.replace(ticketHref(tab),{scroll:false});
        }}/>
        : transfer ? <div className="notice stack">
          <p>{active.ticket_types?.events?.ticket_transfers_allowed===false ? 'Ticket transfers are disabled for this event.' : 'This ticket is unavailable for transfer.'}</p>
          <Link className="plain" href={ticketHref(tab,active.id)}>Back to ticket</Link>
        </div> : <TicketDetail key={active.id} order={active} checking={checking} refreshPayment={() => refreshPayment(active)} tab={tab} now={now}/>
      : <div className="notice stack"><p>We couldn’t find that ticket in your account.</p>
          <Link className="plain" href={ticketHref(tab)}>Back to my tickets</Link></div>)}
    {!loadingOrders && !selectedTicket && (rows.length
      ? <ul className="ticket-list">
        {rows.map((item) => <li key={item.id}><TicketCard order={item} tab={tab} now={now}/></li>)}
      </ul>
      : <div className="ticket-empty">
          <Ticket size={28} aria-hidden="true"/><p>{emptyMessages[tab === 'history' ? 'history' : 'tickets']}</p>
          <Link className="button secondary" href="/?tab=discover">Explore events</Link>
        </div>)}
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
  return <section className="stack" aria-label={tab==='history' ? 'Ticket history' : 'Upcoming tickets'} aria-busy={loading}>
    {rows.length ? <ul className="ticket-list">
      {rows.map(order=><li key={order.id}><TicketCard order={order} tab={tab} now={now}/></li>)}
    </ul> : page && !page.nextCursor && <div className="ticket-empty">
      <Ticket size={28} aria-hidden="true"/><p>{emptyMessages[tab]}</p>
      <Link className="button secondary" href="/?tab=discover">Explore events</Link>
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
  return Boolean(order.tickets?.minted_at && !order.transfer_pending && !order.sent_transfer && !order.activated_at && order.ticket_types?.events
    && order.ticket_types.events.ticket_transfers_allowed!==false && Date.parse(order.ticket_types.events.starts_at) > now);
}

function TicketCard({order,tab,now}: {order:TicketOrder;tab:TicketTab;now:number}) {
  const event = order.ticket_types?.events;
  const eventLink = event?.slug && eventHref(event.slug,undefined,1,ticketHref(tab));
  const canTransfer = transferOpen(order,now);
  const countdownStart = ticketCountdownStart(order);
  const owned = Boolean(order.tickets?.minted_at && !order.sent_transfer);
  return <div className="ticket-list-entry"><Link className="ticket-list-card" data-owned={owned} href={ticketHref(tab,order.id)}>
    <span className="ticket-thumbnail">
      {event?.image_url ? <img src={event.image_url} alt="" loading="lazy"/> : <Ticket size={28} aria-hidden="true"/>}
    </span>
    <span className="ticket-list-info">
      <strong>{event?.title ?? 'Outsyd ticket'}</strong>
      {event && <><span>{eventDate(event.starts_at)}</span><span>{ticketLocationLabel(order)}</span></>}
      {countdownStart && <EventCountdown startsAt={countdownStart}/>}
    </span>
    <span className="ticket-list-meta">
      {order.ticket_types?.name && <span className="ticket-tier">{order.ticket_types.name}</span>}
      {!order.tickets && (order.quantity ?? 1) > 1 && <span>{order.quantity} tickets</span>}
      <span className={owned ? 'ticket-owned' : 'muted'}>{ticketStatus(order)}{owned && <Check size={14} aria-hidden="true"/>}</span>
    </span>
  </Link>{canTransfer && <Link className="plain ticket-card-transfer" href={ticketHref(tab,order.id,true)}>Transfer ticket</Link>}
    {eventLink && <Link className="plain ticket-card-transfer" href={eventLink}>View event</Link>}
  </div>;
}

function TicketDetail({order,checking,refreshPayment,tab,now}: {order:TicketOrder;checking:boolean;refreshPayment:() => void;tab:TicketTab;now:number}) {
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
  const owned = Boolean(nft?.minted_at && !order.transfer_pending && !sent);
  const canEnter = owned && !activated;
  const explorerBase = nft && ticketChain(nft.chain_id)?.blockExplorers.default.url;
  const expired = Date.parse(order.expires_at) <= Date.now();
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
      <Wallet size={22} aria-hidden="true"/>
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
    {order.status === 'pending' && <div className="ticket-actions">
      {order.checkout_url && !expired && <a className="button primary" href={order.checkout_url}>Resume checkout <ArrowUpRight size={16} aria-hidden="true"/></a>}
      <button className="button secondary" type="button" disabled={checking} onClick={refreshPayment}>{checking ? 'Checking…' : 'Check payment'}</button>
    </div>}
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
