import 'server-only';
import { randomUUID } from 'node:crypto';
import { BaseError, ContractFunctionRevertedError, createWalletClient, encodeFunctionData, http, isAddress, keccak256, parseAbi, zeroAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { linkedWallet,linkedWalletAddresses } from './auth';
import { db,RequestError,required,ticketWorkspaceJoin } from './db';
import { hasHostedDatabase,paystackTestMode } from './mode';
import { chainClient,confirmations,configuredAddress,configuredChain } from './payments';
import { requireTicketRpcUrl,ticketRpcUrl } from './ticket-rpc';

const abi = parseAbi([
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function ticketTransfersEnabled() pure returns (bool)',
  'function transferTicket(address from,address recipient,uint256 tokenId)',
  'error InvalidTicketTransfer()',
]);
type Ticket = {id:string;owner_did:string|null;owner_wallet:Address;contract_address:Address;chain_id:number;token_id:string;minted_at:string|null;revoked_at:string|null};
type TransferJob = {id:string;ticket_id:string;from_wallet:Address;to_wallet:Address;tx_hash:Hex|null;tx_raw:Hex|null};
const ticketFields = 'id,owner_did,owner_wallet,contract_address,chain_id,token_id,minted_at,revoked_at';

export async function queueTransfer(did:string,ticketId:string,recipient:{kind:'wallet'|'username';value:string},message:string) {
  if (!hasHostedDatabase()) throw new RequestError('Transfers require a ticket issued by Outsyd’s hosted contract.',409);
  if (!ticketRpcUrl() || !process.env.NFT_MINTER_PRIVATE_KEY || !process.env.CRON_SECRET || !process.env.PRIVY_APP_SECRET) {
    throw new RequestError('The ticket transfer issuer is unavailable.',503);
  }
  const database = db();
  const {data,error} = await database.from('tickets').select(`${ticketFields},${ticketWorkspaceJoin}`)
    .eq('id',ticketId).eq('orders.ticket_types.events.is_test',paystackTestMode()).maybeSingle();
  if (error) throw error;
  const ticket = data as Ticket|null;
  if (!ticket?.minted_at || (ticket.owner_did && ticket.owner_did !== did)) {
    throw new RequestError('We couldn’t find an issued ticket in your account.',404);
  }
  await linkedWallet(did,ticket.owner_wallet);
  if (ticket.revoked_at) throw new RequestError('This ticket has been refunded.',409);
  const chain = configuredChain();
  if (chain.id !== ticket.chain_id) throw new RequestError('The issuer for this ticket’s Ethereum network is unavailable.',409);
  const client = chainClient();
  if (await client.getChainId() !== ticket.chain_id) throw new Error('NFT chain mismatch.');
  const {contract_address:address} = ticket;
  const enabled = await client.readContract({address,abi,functionName:'ticketTransfersEnabled'}).catch(()=>false);
  if (!enabled) throw new RequestError('This ticket was issued on a contract that locks ownership.',409);
  const owner = await client.readContract({address,abi,functionName:'ownerOf',args:[BigInt(ticket.token_id)]});
  if (owner.toLowerCase() !== ticket.owner_wallet.toLowerCase()) throw new RequestError('The blockchain shows a different owner for this ticket.',409);

  let recipientDid:string|null = null;
  let wallet = recipient.value;
  if (recipient.kind === 'username') {
    const result = await database.from('profiles').select('privy_did').eq('details->>username',recipient.value).maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) throw new RequestError('We couldn’t find that Outsyd username.',404);
    recipientDid = result.data.privy_did;
    wallet = (await linkedWalletAddresses(result.data.privy_did))[0] ?? '';
    if (!wallet) throw new RequestError('That account needs to set up an Ethereum ticket wallet first.',409);
  }
  if (!isAddress(wallet) || wallet.toLowerCase() === zeroAddress) throw new RequestError('Enter a valid Ethereum wallet address.',400);
  if (wallet.toLowerCase() === ticket.owner_wallet || recipientDid === did) throw new RequestError('Choose another recipient.',400);
  const {data:id,error:queueError} = await database.rpc('queue_outsyd_transfer',{
    p_ticket:ticketId,p_sender:did,p_from:ticket.owner_wallet,p_recipient:recipientDid,p_to:wallet.toLowerCase(),p_message:message,
  });
  if (queueError?.code === 'P0001') throw new RequestError(queueError.message,409);
  if (queueError) throw queueError;
  return {id};
}

export async function runTransfer() {
  const database = db();
  const lease = randomUUID();
  const chain = configuredChain();
  const {data,error} = await database.rpc('claim_outsyd_transfer',{
    p_lease:lease,p_chain:chain.id,p_contract:configuredAddress('NFT_CONTRACT_ADDRESS').toLowerCase(),p_test:paystackTestMode(),
  });
  if (error) throw error;
  const job = data?.[0] as TransferJob | undefined;
  if (!job) return 'idle';
  async function update(values:object) {
    const result = await database.from('ticket_transfers').update(values).eq('id',job!.id).eq('lease_token',lease).select('id').single();
    if (result.error) throw result.error;
  }
  async function release(delay:number,values:object = {}) {
    await update({lease_token:null,lease_until:null,retry_after:new Date(Date.now()+delay).toISOString(),...values});
  }
  try {
    const {data:row,error:readError} = await database.from('tickets').select(ticketFields).eq('id',job.ticket_id).single();
    if (readError) throw readError;
    const ticket = row as Ticket;
    if (ticket.revoked_at && !job.tx_raw) {
      await release(0,{status:'failed'});
      return 'refunded';
    }
    const address = ticket.contract_address;
    const client = chainClient();
    if (chain.id !== ticket.chain_id || await client.getChainId() !== ticket.chain_id) throw new Error('NFT chain mismatch.');
    const tokenId = BigInt(ticket.token_id);
    let raw = job.tx_raw;
    let hash = job.tx_hash;
    if (!raw || !hash) {
      const account = privateKeyToAccount(required('NFT_MINTER_PRIVATE_KEY') as Hex);
      const wallet = createWalletClient({account,chain,transport:http(requireTicketRpcUrl(),{timeout:8000,retryCount:0})});
      const simulation = await client.simulateContract({account,address,abi,functionName:'transferTicket',
        args:[job.from_wallet,job.to_wallet,tokenId]}).catch((cause:unknown)=>{
        if (cause instanceof BaseError && cause.walk((item)=>item instanceof ContractFunctionRevertedError)) return null;
        throw cause;
      });
      if (!simulation) {
        await release(0,{status:'failed'});
        return 'reverted';
      }
      const request = await wallet.prepareTransactionRequest({account,type:'eip1559',to:address,
        data:encodeFunctionData({abi,functionName:'transferTicket',args:[job.from_wallet,job.to_wallet,tokenId]}),
      });
      raw = await account.signTransaction({...request,chainId:chain.id});
      hash = keccak256(raw);
      await update({tx_raw:raw,tx_hash:hash});
    }
    const receipt = await client.getTransactionReceipt({hash}).catch((cause:Error)=>{
      if (cause.name !== 'TransactionReceiptNotFoundError') throw cause;
      return null;
    });
    if (!receipt) {
      await client.sendRawTransaction({serializedTransaction:raw}).catch(()=>null);
      await release(12000);
      return 'submitted';
    }
    if ((await client.getBlockNumber()) - receipt.blockNumber + 1n < confirmations()) {
      await release(12000);
      return 'confirming';
    }
    if (receipt.status !== 'success') {
      await release(0,{status:'failed',tx_raw:null});
      return 'reverted';
    }
    const owner = await client.readContract({address,abi,functionName:'ownerOf',args:[tokenId]});
    if (owner.toLowerCase() !== job.to_wallet) throw new Error('Transferred ticket owner did not match the recipient.');
    const result = await database.rpc('confirm_outsyd_transfer',{p_id:job.id,p_lease:lease});
    if (result.error) throw result.error;
    return 'confirmed';
  } catch (cause) {
    await release(30000);
    throw cause;
  }
}
