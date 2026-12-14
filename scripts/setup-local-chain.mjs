import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPublicClient, createWalletClient, http, isAddress } from 'viem';
import { foundry } from 'viem/chains';
import { compileTicket } from './compile.mjs';

const dir = resolve('.outsyd-local');
const config = resolve(dir,'chain.json');
const transport = http('http://127.0.0.1:8545',{timeout:5000,retryCount:0});
const client = createPublicClient({chain:foundry,transport});
if (await client.getChainId() !== foundry.id) throw new Error('Expected local Anvil chain 31337.');
const wallet = createWalletClient({chain:foundry,transport});
try {
  const existing = JSON.parse(readFileSync(config,'utf8'));
  if (isAddress(existing.contract) && isAddress(existing.minter) && await client.getCode({address:existing.contract})) {
    console.log('Local ticket contract ready at',existing.contract);
    process.exit(0);
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const [minter] = await wallet.getAddresses();
if (!minter) throw new Error('Anvil has no unlocked test account.');
const { abi,evm } = compileTicket();
const hash = await wallet.deployContract({account:minter,abi,bytecode:'0x'+evm.bytecode.object,args:[minter,minter]});
const receipt = await client.waitForTransactionReceipt({hash});
if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error('Local contract deployment failed.');
mkdirSync(dir,{recursive:true});
writeFileSync(config,JSON.stringify({contract:receipt.contractAddress,minter},null,2));
console.log('Local ticket contract ready at',receipt.contractAddress);
