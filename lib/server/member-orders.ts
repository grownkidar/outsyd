import 'server-only';
import { receivedTicketId,ticketMatches,type TicketHistoryCursor,type TicketHistoryPage,type TicketOrder } from '@/lib/ticket-view';
import { isUndisclosedLocation } from '@/lib/catalog';
import { db } from './db';
import { localOrderRows,localOrders } from './local-tickets';
import { hasHostedDatabase,localTestingEnabled,paystackTestMode } from './mode';
import { linkedWalletAddresses } from './auth';

const orderFields = 'id,privy_did,method,status,paid_at,wallet_address,quantity,created_at,ticket_types!inner(name,events!inner(id,slug,published,is_test,title,starts_at,ends_at,venue,city,image_url,ticket_transfers_allowed,countdown_enabled))';
const issuedTicketFields = `id,owner_wallet,chain_id,contract_address,token_id,mint_hash,minted_at,revoked_at,created_at,orders!inner(${orderFields})`;
const ticketFields = `${issuedTicketFields},promoter_checkins(checked_in_at),ticket_transfers(id,status,to_wallet,message,confirmed_at)`;
type TicketEvent = NonNullable<NonNullable<TicketOrder['ticket_types']>['events']>;
type Payment = Omit<TicketOrder,'tickets'|'ticket_types'> & {created_at:string;privy_did:string;
  ticket_types?:{name:string;events?:TicketEvent & {published:boolean;is_test:boolean}}};
type Transfer = {id:string;status:string;to_wallet:string;message:string|null;confirmed_at:string|null};
type IssuedTicket = NonNullable<TicketOrder['tickets']> & {id:string;owner_wallet:string;created_at:string;orders:Payment};
type OwnedTicket = IssuedTicket & {ticket_transfers:Transfer[];promoter_checkins:{checked_in_at:string}|null};
type SentTransfer = {id:string;confirmed_at:string;to_wallet:string;tx_hash:string|null;tickets:IssuedTicket};
const historyPageSize = 25;

function privatePayment({privy_did:_owner,created_at:_created,ticket_types,...payment}:Payment) {
  if (!ticket_types?.events) return {...payment,ticket_types};
  const {published,is_test,slug,...details} = ticket_types.events;
  return {...payment,ticket_types:{name:ticket_types.name,
    events:{...details,slug:published && is_test===paystackTestMode() ? slug : undefined}}};
}

function memberWallets(did:string) {
  return process.env.PRIVY_APP_SECRET ? linkedWalletAddresses(did).catch(() => []) : Promise.resolve([] as string[]);
}

export async function memberOrders(did:string,{ids,linkedWallets,includePaymentReviews=false}: {
  ids?:string[];linkedWallets?:string[];includePaymentReviews?:boolean;
} = {}): Promise<TicketOrder[]> {
  if (ids?.length===0) return [];
  if (localTestingEnabled()) return localOrders(did,ids);
  if (!hasHostedDatabase()) return [];
  const database = db();
  const test = paystackTestMode();
  const external = linkedWallets ? Promise.resolve(linkedWallets) : memberWallets(did);
  const paymentQuery = includePaymentReviews ? database.from('orders').select(orderFields).eq('privy_did',did)
    .eq('ticket_types.events.is_test',test).eq('status','payment_review').not('paid_at','is',null)
    .order('paid_at',{ascending:false}).limit(100) : null;
  const ownedQuery = database.from('tickets').select(ticketFields).eq('owner_did',did).eq('orders.ticket_types.events.is_test',test)
    .eq('orders.status','paid').order('created_at',{ascending:false}).limit(100);
  const sentQuery = database.from('ticket_transfers').select(`id,confirmed_at,to_wallet,tx_hash,tickets!inner(${issuedTicketFields})`)
    .eq('from_did',did).eq('tickets.orders.ticket_types.events.is_test',test).eq('status','confirmed').not('confirmed_at','is',null)
    .eq('tickets.orders.status','paid').order('confirmed_at',{ascending:false}).limit(100);
  const [paymentRows, ownedRows, walletRows, sentRows] = await Promise.all([
    ids ? paymentQuery?.in('id',ids) : paymentQuery,
    ids ? ownedQuery.in('id',ids) : ownedQuery,
    external.then(async (wallets)=>{
      if (!wallets.length) return {data:[],error:null};
      const query = database.from('tickets').select(ticketFields).is('owner_did',null)
        .in('owner_wallet',wallets).eq('orders.ticket_types.events.is_test',test).eq('orders.status','paid')
        .order('created_at',{ascending:false}).limit(100);
      return ids ? await query.in('id',ids) : await query;
    }),
    ids ? sentQuery.in('id',ids) : sentQuery,
  ]);
  if (paymentRows?.error) throw paymentRows.error;
  if (ownedRows.error) throw ownedRows.error;
  if (walletRows.error) throw walletRows.error;
  if (sentRows.error) throw sentRows.error;
  const tickets = [...ownedRows.data,...walletRows.data] as unknown as OwnedTicket[];
  const rows = tickets.map(({id,owner_wallet,created_at,orders,ticket_transfers,promoter_checkins,...nft})=>{
    const received = ticket_transfers.filter((job)=>job.to_wallet === owner_wallet && job.confirmed_at)
      .sort((a,b)=>b.confirmed_at!.localeCompare(a.confirmed_at!))[0];
    return {date:received?.confirmed_at ?? created_at,value:{
      ...privatePayment(orders),id,payment_order_id:orders.id,wallet_address:owner_wallet,tickets:nft,
      quantity:1,paid_at:orders.privy_did === did ? orders.paid_at : null,
      transfer_pending:ticket_transfers.some(({status})=>status === 'pending'),
      activated_at:promoter_checkins?.checked_in_at ?? null,
      received_transfer:received?.confirmed_at ? {id:received.id,message:received.message,confirmed_at:received.confirmed_at} : undefined,
    }};
  });
  const payments = ((paymentRows?.data ?? []) as unknown as Payment[]).map(order=>({date:order.paid_at ?? order.created_at,value:{...privatePayment(order),tickets:null}}));
  const sent = (sentRows.data as unknown as SentTransfer[]).map(({id,confirmed_at,to_wallet,tx_hash,tickets})=>{
    const {id:ticket_id,owner_wallet:_currentOwner,created_at:_created,orders,...nft} = tickets;
    return {date:confirmed_at,value:{
      ...privatePayment(orders),id,payment_order_id:orders.id,wallet_address:to_wallet,tickets:nft,quantity:1,
      paid_at:orders.privy_did===did ? orders.paid_at : null,
      sent_transfer:{ticket_id,confirmed_at,tx_hash},
    }};
  });
  const records = [...rows,...payments,...sent].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  let visible = records;
  if (records.length) {
    const {data,error} = await database.from('member_ticket_removals').select('item_id,removed_at')
      .eq('privy_did',did).eq('is_test',test).in('item_id',records.map(({value})=>value.id));
    if (error) throw error;
    const removed = new Map(data.map(row=>[row.item_id,Date.parse(row.removed_at)]));
    visible = records.filter(({date,value})=>(removed.get(value.id) ?? 0)<Date.parse(date));
  }
  const orders:TicketOrder[] = visible.slice(0,100).map(({value})=>value);
  const undisclosed = orders.filter(order=>{
    const event = order.ticket_types?.events;
    return order.tickets && !order.tickets.revoked_at && !order.sent_transfer && order.status==='paid' && order.method!=='grant' && event &&
      (isUndisclosedLocation(event.venue) || isUndisclosedLocation(event.city));
  });
  if (undisclosed.length) {
    const {data,error} = await database.rpc('outsyd_member_ticket_venues',{
      p_did:did,p_tickets:undisclosed.map(order=>order.id),p_wallets:await external,
    });
    if (error) throw error;
    const venues = new Map<string,string>(data.map(({ticket_id,venue}:{ticket_id:string;venue:string})=>[ticket_id,venue]));
    for (const order of undisclosed) order.private_venue=venues.get(order.id);
  }
  const received = orders.flatMap(order=>{
    const id = receivedTicketId(order);
    return id ? [{order,id}] : [];
  });
  if (!received.length) return orders;
  const views = await database.from('ticket_receipt_views').select('receipt_id').eq('privy_did',did).in('receipt_id',received.map(({id})=>id));
  if (views.error) throw views.error;
  const seen = new Set(views.data.map(({receipt_id})=>receipt_id));
  for (const {order,id} of received) if (!seen.has(id)) order.unseen_receipt = id;
  return orders;
}

export async function memberTicketPage(did:string, activeOnly:boolean, after?:TicketHistoryCursor): Promise<TicketHistoryPage> {
  const pageSize = activeOnly ? 100 : historyPageSize;
  if (localTestingEnabled()) {
    if (!activeOnly) return {orders:[],nextCursor:null};
    const rows = localOrderRows(did,pageSize+1,undefined,after);
    const last = rows[pageSize-1];
    const orders = rows.slice(0,pageSize).map(({order})=>order);
    return {orders:orders.filter(order=>ticketMatches(order,'tickets')),
      nextCursor:rows.length>pageSize ? `${last.at}|${last.order.id}` : null};
  }
  if (!hasHostedDatabase()) return {orders:[],nextCursor:null};
  const wallets = await memberWallets(did);
  const {data,error} = await db().rpc('outsyd_member_ticket_tab_index',{
    p_did:did,p_wallets:wallets,p_test:paystackTestMode(),p_at:after?.at ?? null,p_id:after?.id ?? null,p_limit:pageSize+1,p_active_only:activeOnly,
  });
  if (error) throw error;
  const page = data as TicketHistoryCursor[];
  const last = page[pageSize-1];
  const ids = page.slice(0,pageSize).map(({id})=>id);
  const records = new Map((await memberOrders(did,{ids,linkedWallets:wallets})).map(order=>[order.id,order]));
  return {orders:ids.flatMap(id=>{const order=records.get(id);return order ? [order] : [];}),
    nextCursor:page.length>pageSize ? `${last.at}|${last.id}` : null};
}

export async function markTicketViewed(did:string,receiptId:string,ticketId?:string) {
  const orders = await memberOrders(did,{ids:ticketId ? [ticketId] : undefined});
  if (!orders.some(order=>order.unseen_receipt===receiptId)) return;
  const {error} = await db().from('ticket_receipt_views').upsert({privy_did:did,receipt_id:receiptId},
    {onConflict:'privy_did,receipt_id',ignoreDuplicates:true});
  if (error) throw error;
}
