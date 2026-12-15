import { parseAbi,type Address } from 'viem';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';
import { chainClient,configuredChain } from '@/lib/server/payments';
import { requireOrganizerAdmin } from '@/lib/server/promoter-registration';
import { ticketRpcUrl } from '@/lib/server/ticket-rpc';

const ownership = parseAbi(['function ownerOf(uint256 tokenId) view returns (address)']);
type Ticket = {id:string;chain_id:number;contract_address:Address;token_id:string;owner_wallet:string|null;mint_hash:string|null;
  minted_at:string|null;attempts:number;retry_after:string;
  orders:{ticket_types:{name:string;events:{title:string}}};
  ticket_transfers:{id:string;status:string;tx_hash:string|null;to_wallet:string}[]};

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    requireOrganizerAdmin(did);
    await requireActiveMember(did);
    if (!hasHostedDatabase()) throw new RequestError('Hosted ticket activity is unavailable.',503);
    const chain = configuredChain();
    const view = new URL(request.url).searchParams.get('view');
    const transfers = view === 'transfers' ? 'ticket_transfers!inner' : 'ticket_transfers';
    let query = db().from('tickets').select(`id,chain_id,contract_address,token_id,owner_wallet,mint_hash,minted_at,attempts,retry_after,orders!inner(ticket_types!inner(name,events!inner(title))),${transfers}(id,status,tx_hash,to_wallet)`)
      .eq('chain_id',chain.id).eq('orders.ticket_types.events.is_test',paystackTestMode())
      .order('created_at',{ascending:false}).limit(12)
      .order('created_at',{referencedTable:'ticket_transfers',ascending:false}).limit(3,{referencedTable:'ticket_transfers'});
    if (view === 'pending') query = query.is('minted_at',null);
    if (view === 'transfers') query = query.eq('ticket_transfers.status','pending');
    const {data,error} = await query;
    if (error) throw error;
    const client = ticketRpcUrl() ? chainClient() : null;
    const rpcAvailable = client && await client.getChainId().then(id=>id===chain.id).catch(()=>false);
    const tickets = await Promise.all((data as unknown as Ticket[]).map(async ({orders,ticket_transfers,...ticket})=>{
      const chainOwner = client && rpcAvailable && ticket.minted_at
        ? await client.readContract({address:ticket.contract_address,abi:ownership,functionName:'ownerOf',args:[BigInt(ticket.token_id)]}).catch(()=>null)
        : null;
      return {...ticket,title:orders.ticket_types.events.title,tier:orders.ticket_types.name,transfers:ticket_transfers,chainOwner};
    }));
    return {chainName:chain.name,checkedAt:new Date().toISOString(),rpcAvailable:Boolean(rpcAvailable),tickets};
  });
}
