import 'server-only';
import { randomUUID } from 'node:crypto';
import { createWalletClient, encodeFunctionData, http, keccak256, parseAbi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { db, getOrder, required } from './db';
import { chainClient, confirmations, configuredAddress, configuredChain } from './payments';
import { ticketMetadata } from './ticket-metadata';
import { requireTicketRpcUrl } from './ticket-rpc';
import { paystackTestMode } from './mode';

const abi = parseAbi(['function mint(address recipient,uint256 tokenId,string uri)', 'function ownerOf(uint256 tokenId) view returns (address)']);
type Job = {
  id: string; order_id: string; contract_address: Address; token_id: string; chain_id: number;
  mint_hash: Hex | null; mint_raw: Hex | null; attempts: number;
};

export async function runMint() {
  const database = db();
  const lease = randomUUID();
  const chain = configuredChain();
  const { data, error } = await database.rpc('claim_outsyd_ticket', {
    p_lease:lease,p_chain:chain.id,p_contract:configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase(),p_test:paystackTestMode(),
  });
  if (error) throw error;
  const job = data?.[0] as Job | undefined;
  if (!job) return 'idle';
  async function update(values: object) {
    const result = await database.from('tickets').update(values).eq('id',job!.id)
      .eq('lease_token',lease).select('id').single();
    if (result.error) throw result.error;
  }
  async function release(delay: number, values: object = {}) {
    await update({ lease_token:null, lease_until:null, retry_after:new Date(Date.now()+delay).toISOString(), ...values });
  }
  try {
    const client = chainClient();
    if (chain.id !== job.chain_id || await client.getChainId() !== job.chain_id) throw new Error('NFT chain mismatch.');
    const order = await getOrder(job.order_id);
    if (!order || order.status !== 'paid') throw new Error('Missing paid order.');
    const address = job.contract_address;
    const recipient = order.wallet_address as Address;
    const tokenId = BigInt(job.token_id);

    let raw = job.mint_raw;
    let hash = job.mint_hash;
    if (!raw || !hash) {
      const {data:tier,error:tierError} = await database.from('ticket_types').select('name,events!inner(title,city,starts_at)')
        .eq('id',order.ticket_type_id).single();
      if (tierError) throw tierError;
      const event = tier.events as unknown as {title:string; city:string; starts_at:string};
      const uri = ticketMetadata(event.title,tier.name,event.city,event.starts_at);
      const account = privateKeyToAccount(required('NFT_MINTER_PRIVATE_KEY') as Hex);
      const wallet = createWalletClient({ account, chain, transport:http(requireTicketRpcUrl(),{timeout:8000,retryCount:0}) });
      const transaction = await wallet.prepareTransactionRequest({
        account, type:'eip1559', to:address, data:encodeFunctionData({abi,functionName:'mint',args:[recipient,tokenId,uri]}),
      });
      raw = await account.signTransaction({ ...transaction, chainId:chain.id });
      hash = keccak256(raw);
      // A retry submits the same signed transaction even if the response to the first broadcast was lost.
      await update({ mint_raw:raw, mint_hash:hash });
    }

    const receipt = await client.getTransactionReceipt({ hash }).catch((cause:Error) => {
      if (cause.name !== 'TransactionReceiptNotFoundError') throw cause;
      return null;
    });
    if (!receipt) {
      await client.sendRawTransaction({ serializedTransaction:raw }).catch(() => null);
      await release(12000);
      return 'submitted';
    }
    if ((await client.getBlockNumber()) - receipt.blockNumber + 1n < confirmations()) {
      await release(12000);
      return 'confirming';
    }
    if (receipt.status !== 'success') {
      await release(Math.min(job.attempts*60000,900000),{mint_raw:null,mint_hash:null});
      return 'reverted';
    }
    const owner = await client.readContract({ address,abi,functionName:'ownerOf',args:[tokenId] });
    if (owner.toLowerCase() !== recipient) throw new Error('Minted ticket owner did not match the order.');
    await release(0,{mint_raw:null,minted_at:new Date().toISOString()});
    return 'minted';
  } catch (cause) {
    await release(Math.min(job.attempts*15000,300000));
    throw cause;
  }
}
