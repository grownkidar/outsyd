import 'server-only';
import { ticketChain } from '@/lib/ticket-chains';
import { resolveTicketRpc } from '@/lib/ticket-rpc';

export function ticketRpcUrl() {
  const chain = ticketChain(process.env.NEXT_PUBLIC_CHAIN_ID);
  return chain && resolveTicketRpc(chain.id,process.env.ETH_RPC_URL,process.env.ALCHEMY_API_KEY);
}

export function requireTicketRpcUrl() {
  const url = ticketRpcUrl();
  if (!url) throw new Error('Configure ETH_RPC_URL or ALCHEMY_API_KEY for the ticket network.');
  return url;
}
