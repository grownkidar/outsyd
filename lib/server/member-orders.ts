import 'server-only';
import type { TicketOrder } from '@/lib/ticket-view';
import { db } from './db';
import { localOrders } from './local-tickets';
import { hasHostedDatabase,localTestingEnabled } from './mode';
import { linkedWalletAddresses } from './auth';

const orderFields = 'id,privy_did,method,status,expires_at,paid_at,checkout_url,wallet_address,quantity,created_at,ticket_types(name,events(title,starts_at,ends_at,venue,city,image_url))';
const ticketFields = `id,owner_wallet,chain_id,contract_address,token_id,mint_hash,minted_at,orders!inner(${orderFields}),ticket_transfers(id,status,to_wallet,message,confirmed_at)`;
type Payment = Omit<TicketOrder,'tickets'> & {created_at:string;privy_did:string};
type Transfer = {id:string;status:string;to_wallet:string;message:string|null;confirmed_at:string|null};
type OwnedTicket = NonNullable<TicketOrder['tickets']> & {id:string;owner_wallet:string;orders:Payment;ticket_transfers:Transfer[]};

function privatePayment({privy_did:_owner,created_at:_created,...payment}:Payment) { return payment; }

export async function memberOrders(did:string): Promise<TicketOrder[]> {
  if (localTestingEnabled()) return localOrders(did);
  if (!hasHostedDatabase()) return [];
  const database = db();
  const external = process.env.PRIVY_APP_SECRET
    ? linkedWalletAddresses(did).catch(() => []) : Promise.resolve([] as string[]);
  const [paymentRows, ownedRows, walletRows] = await Promise.all([
    database.from('orders').select(orderFields).eq('privy_did',did).neq('status','paid').order('created_at',{ascending:false}).limit(100),
    database.from('tickets').select(ticketFields).eq('owner_did',did).order('created_at',{ascending:false}).limit(100),
    external.then(async (wallets)=>wallets.length ? await database.from('tickets').select(ticketFields).is('owner_did',null)
      .in('owner_wallet',wallets).order('created_at',{ascending:false}).limit(100) : {data:[],error:null}),
  ]);
  if (paymentRows.error) throw paymentRows.error;
  if (ownedRows.error) throw ownedRows.error;
  if (walletRows.error) throw walletRows.error;
  const tickets = [...ownedRows.data,...walletRows.data] as unknown as OwnedTicket[];
  const rows = tickets.map(({id,owner_wallet,orders,ticket_transfers,...nft})=>{
    const received = ticket_transfers.filter((job)=>job.to_wallet === owner_wallet && job.confirmed_at)
      .sort((a,b)=>b.confirmed_at!.localeCompare(a.confirmed_at!))[0];
    return {date:received?.confirmed_at ?? orders.created_at,value:{
      ...privatePayment(orders),id,payment_order_id:orders.id,wallet_address:owner_wallet,tickets:nft,
      quantity:1,paid_at:orders.privy_did === did ? orders.paid_at : null,checkout_url:null,
      transfer_pending:ticket_transfers.some(({status})=>status === 'pending'),
      received_transfer:received?.confirmed_at ? {id:received.id,message:received.message,confirmed_at:received.confirmed_at} : undefined,
    }};
  });
  const payments = (paymentRows.data as unknown as Payment[]).map((order)=>({date:order.created_at,value:{...privatePayment(order),tickets:null}}));
  return [...rows,...payments].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,100).map(({value})=>value);
}
