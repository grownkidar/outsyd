import { z } from 'zod';
import { authenticate,linkedWalletAddresses } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { configuredAddress,configuredChain } from '@/lib/server/payments';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';
import { alchemyBaseHost } from '@/lib/ticket-rpc';
import { limitRequest } from '@/lib/server/request-limits';

const ownerPage = z.object({
  ownedNfts:z.array(z.object({contract:z.object({address:z.string()}),tokenId:z.string().regex(/^\d{1,78}$/)})),
  pageKey:z.string().max(2048).optional(),
});

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await limitRequest(did,'wallet-lookup');
    await requireActiveMember(did);
    const chain = configuredChain();
    const host = alchemyBaseHost(chain.id);
    const key = process.env.ALCHEMY_API_KEY?.trim();
    if (!host || !key || !process.env.NFT_CONTRACT_ADDRESS || !hasHostedDatabase()) {
      throw new RequestError('Base wallet lookup is awaiting configuration.',503);
    }
    const contract = configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase();
    const params = new URL(request.url).searchParams;
    const wallets = [...new Set(await linkedWalletAddresses(did))];
    const wallet = params.get('wallet')?.toLowerCase() ?? wallets[0];
    if (!wallet) return {chainId:chain.id,wallets,wallet:null,contract,tickets:[],cursor:null};
    if (!wallets.includes(wallet)) throw new RequestError('Choose a wallet linked to your account.',403);
    const cursor = params.get('cursor');
    if (cursor && cursor.length>2048) throw new RequestError('Invalid wallet results page.',400);
    const url = new URL(`https://${host}/nft/v3/${encodeURIComponent(key)}/getNFTsForOwner`);
    url.search = new URLSearchParams({owner:wallet,'contractAddresses[]':contract,withMetadata:'false',pageSize:'25',orderBy:'transferTime'}).toString();
    if (cursor) url.searchParams.set('pageKey',cursor);
    const response = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)}).catch(()=>null);
    const result = ownerPage.safeParse(response?.ok ? await response.json().catch(()=>null) : null);
    if (!result.success) throw new RequestError('Could not check Base wallet ownership. Try again shortly.',503);
    const ids = [...new Set(result.data.ownedNfts.filter(nft=>nft.contract.address.toLowerCase()===contract).map(nft=>nft.tokenId))];
    const labels = new Map<string,{title:string;tier:string}>();
    if (ids.length) {
      const {data,error} = await db().from('tickets').select('token_id,orders!inner(ticket_types!inner(name,events!inner(title)))')
        .eq('chain_id',chain.id).eq('contract_address',contract).in('token_id',ids)
        .eq('orders.ticket_types.events.is_test',paystackTestMode());
      if (error) throw error;
      for (const item of data as unknown as {token_id:string;orders:{ticket_types:{name:string;events:{title:string}}}}[]) {
        labels.set(item.token_id,{title:item.orders.ticket_types.events.title,tier:item.orders.ticket_types.name});
      }
    }
    const tickets = ids.flatMap(tokenId=>{
      const label = labels.get(tokenId);
      return label ? [{tokenId,...label}] : [];
    });
    return {chainId:chain.id,wallets,wallet,contract,tickets,cursor:result.data.pageKey ?? null};
  });
}
