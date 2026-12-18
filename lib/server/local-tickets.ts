import 'server-only';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, http, isAddress, parseAbi, parseAbiItem,
  type Address, type Hex,
} from 'viem';
import { foundry } from 'viem/chains';
import { testCapacity, testEvent } from '@/lib/test-event';
import type { TicketHistoryCursor,TicketOrder } from '@/lib/ticket-view';
import { localDb, localDirectory } from './local-db';
import { RequestError } from './db';
import { ticketMetadata } from './ticket-metadata';

const abi = parseAbi([
  'function mint(address recipient,uint256 tokenId,string uri)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'error ERC721NonexistentToken(uint256 tokenId)',
]);
const transfer = parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)');
const transport = http('http://127.0.0.1:8545',{timeout:5000,retryCount:0});
const client = createPublicClient({chain:foundry,transport});
const wallet = createWalletClient({chain:foundry,transport});
const inProgress = new Map<string,Promise<void>>();

type LocalTicket = {
  id: string; tier_id: string; wallet_address: Address; contract_address: Address;
  token_id: string; mint_hash: Hex | null; minted_at: string | null;
  created_at: string;
};

async function chainSetup() {
  try {
    const config = JSON.parse(readFileSync(resolve(localDirectory,'chain.json'),'utf8'));
    if (!isAddress(config.contract) || !isAddress(config.minter) || await client.getChainId() !== foundry.id ||
      !await client.getCode({address:config.contract})) throw new Error();
    return {contract:config.contract as Address,minter:config.minter as Address};
  } catch {
    throw new RequestError('The local NFT network is unavailable. Start Anvil and set up the local ticket contract.',503);
  }
}

export function localOrderRows(did:string, limit:number, ids?:string[], after?:TicketHistoryCursor) {
  const rows = localDb().prepare(`select * from test_tickets where privy_did=?
    and not exists (select 1 from local_ticket_removals removal
      where removal.privy_did=test_tickets.privy_did and removal.ticket_id=test_tickets.id)
    and (? is null or id in (select value from json_each(?)))
    and (? is null or (created_at,id)<(?,?)) order by created_at desc,id desc limit ?`)
    .all(did,ids ? 1 : null,JSON.stringify(ids ?? []),after?.at ?? null,after?.at ?? null,after?.id ?? null,limit);
  return (rows as unknown as LocalTicket[]).map((item) => ({at:item.created_at,order:localTicketOrder(item)}));
}

export function localOrders(did:string, ids?:string[]): TicketOrder[] {
  return localOrderRows(did,50,ids).map(({order})=>order);
}

function localTicketOrder(item:LocalTicket): TicketOrder {
  return {
    id:item.id, method:'test', status:'paid', paid_at:null,
    wallet_address:item.wallet_address,
    ticket_types: {name:testEvent.ticket_types.find((tier) => tier.id === item.tier_id)?.name ?? 'Regular', events:testEvent},
    tickets:{chain_id:foundry.id,contract_address:item.contract_address,token_id:item.token_id,mint_hash:item.mint_hash,minted_at:item.minted_at},
  };
}

async function mint(row: LocalTicket, minter: Address, tier: string) {
  const tokenId = BigInt(row.token_id);
  let owner = await client.readContract({address:row.contract_address,abi,functionName:'ownerOf',args:[tokenId]}).catch((error:unknown) => {
    const cause = error instanceof BaseError ? error.walk((item) => item instanceof ContractFunctionRevertedError) : null;
    if (!(cause instanceof ContractFunctionRevertedError) || cause.data?.errorName !== 'ERC721NonexistentToken') throw error;
    return null;
  });
  let hash = row.mint_hash;
  if (!owner) {
    const uri = ticketMetadata(testEvent.title,tier,testEvent.city,testEvent.starts_at);
    hash = await wallet.writeContract({
      account:minter,address:row.contract_address,abi,functionName:'mint',args:[row.wallet_address,tokenId,uri],
    });
    localDb().prepare('update test_tickets set mint_hash=? where id=?').run(hash,row.id);
    const receipt = await client.waitForTransactionReceipt({hash,timeout:10000});
    if (receipt.status !== 'success') throw new Error('Local mint reverted.');
    owner = await client.readContract({address:row.contract_address,abi,functionName:'ownerOf',args:[tokenId]});
  } else if (!hash) {
    const logs = await client.getLogs({address:row.contract_address,event:transfer,args:{tokenId},fromBlock:0n});
    hash = logs[0]?.transactionHash ?? null;
  }
  if (owner.toLowerCase() !== row.wallet_address.toLowerCase() || !hash) throw new Error('Could not verify local ticket ownership.');
  localDb().prepare('update test_tickets set mint_hash=?,minted_at=coalesce(minted_at,?) where id=?').run(hash,new Date().toISOString(),row.id);
}

export async function claimLocalTicket(did: string, tierId: string, address: Address) {
  const tier = testEvent.ticket_types.find((item) => item.id === tierId);
  if (!tier || Date.parse(testEvent.starts_at) <= Date.now()) throw new RequestError('This test ticket is unavailable.',404);
  const chain = await chainSetup();
  const database = localDb();
  database.exec('begin immediate');
  let row: LocalTicket;
  try {
    const existing = database.prepare('select * from test_tickets where privy_did=? and tier_id=?').get(did,tierId) as LocalTicket | undefined;
    if (existing) {
      if (existing.wallet_address.toLowerCase() !== address.toLowerCase()) {
        throw new RequestError('You already reserved this test ticket for another wallet. Check My tickets.',409);
      }
      if (existing.contract_address !== chain.contract) throw new RequestError('This ticket belongs to an earlier local contract.',409);
      row = existing;
    } else {
      if (database.prepare('select 1 from test_tickets where privy_did=?').get(did)) {
        throw new RequestError('Your account has already reserved a ticket for this test event.',409);
      }
      const { count } = database.prepare('select count(*) as count from test_tickets where tier_id=?').get(tierId) as {count:number};
      if (count >= testCapacity[tierId]) throw new RequestError('This test ticket tier is sold out.',409);
      const id = randomUUID();
      const tokenId = BigInt('0x' + id.replaceAll('-','')).toString();
      row = database.prepare(`insert into test_tickets
        (id,privy_did,tier_id,wallet_address,contract_address,token_id,created_at) values (?,?,?,?,?,?,?) returning *`)
        .get(id,did,tierId,address,chain.contract,tokenId,new Date().toISOString()) as unknown as LocalTicket;
    }
    database.exec('commit');
  } catch (error) {
    database.exec('rollback');
    throw error;
  }

  let job = inProgress.get(row.id);
  if (!job) {
    job = mint(row,chain.minter,tier.name).finally(() => inProgress.delete(row.id));
    inProgress.set(row.id,job);
  }
  await job;
  return {id:row.id};
}
