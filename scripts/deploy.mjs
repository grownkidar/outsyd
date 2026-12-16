import { createPublicClient, createWalletClient, http, isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base,baseSepolia,mainnet,sepolia } from 'viem/chains';
import { compileTicket } from './compile.mjs';
import { resolveTicketRpc } from '../lib/ticket-rpc.ts';

const id = process.env.NEXT_PUBLIC_CHAIN_ID ?? '11155111';
const chain = [base,baseSepolia,mainnet,sepolia].find(network=>network.id===Number(id));
const { ETH_RPC_URL, ALCHEMY_API_KEY, DEPLOYER_PRIVATE_KEY, NFT_ADMIN_ADDRESS, NFT_MINTER_ADDRESS } = process.env;
const rpcUrl = chain && resolveTicketRpc(chain.id,ETH_RPC_URL,ALCHEMY_API_KEY);
if (!chain || !rpcUrl || !DEPLOYER_PRIVATE_KEY || !isAddress(NFT_ADMIN_ADDRESS ?? '') || !isAddress(NFT_MINTER_ADDRESS ?? '')) {
  throw new Error('Set the chain, RPC URL, deployer key, admin address and minter address before deployment.');
}
if (NFT_ADMIN_ADDRESS.toLowerCase() === NFT_MINTER_ADDRESS.toLowerCase()) {
  throw new Error('Use a separate wallet for the contract admin and the mint worker.');
}
const account = privateKeyToAccount(DEPLOYER_PRIVATE_KEY);
const transport = http(rpcUrl);
const rpc = createPublicClient({ chain, transport });
if (await rpc.getChainId() !== chain.id) throw new Error('RPC chain ID does not match deployment settings.');
const wallet = createWalletClient({ chain, account, transport });
const { abi, evm } = compileTicket();
const hash = await wallet.deployContract({ abi, bytecode: '0x' + evm.bytecode.object, args: [NFT_ADMIN_ADDRESS, NFT_MINTER_ADDRESS] });
console.log('Deployment transaction', hash);
const result = await rpc.waitForTransactionReceipt({ hash, confirmations: 2 });
if (result.status !== 'success' || !result.contractAddress) throw new Error('Contract deployment failed.');
console.log('NFT_CONTRACT_ADDRESS=' + result.contractAddress);
