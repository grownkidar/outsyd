import 'server-only';
import type { CheckoutAvailability } from '@/lib/catalog';
import { ticketChain,ticketChainMatchesMode } from '@/lib/ticket-chains';
import { ticketRpcUrl } from './ticket-rpc';

export const hasHostedDatabase = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
export const localTestingEnabled = () => process.env.OUTSYD_LOCAL_TESTING === '1' && !hasHostedDatabase();
export const paystackTestMode = () => Boolean(process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_'));
export const ticketFinanceEnabled = () => process.env.OUTSYD_TICKET_FINANCE_ENABLED==='1';
export const livePaystackOnBaseSepolia = () => process.env.OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA==='1'
  && ticketChain(process.env.NEXT_PUBLIC_CHAIN_ID)?.id===84532
  && Boolean(process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_live_'));

export function checkoutAvailability(): CheckoutAvailability {
  const issuer = hasHostedDatabase() && Boolean(process.env.PRIVY_APP_SECRET && ticketRpcUrl() &&
    process.env.NFT_CONTRACT_ADDRESS && process.env.NFT_MINTER_PRIVATE_KEY && process.env.CRON_SECRET);
  const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  const chain = ticketChain(process.env.NEXT_PUBLIC_CHAIN_ID);
  const temporary = livePaystackOnBaseSepolia();
  const compatible = Boolean(chain && ticketChainMatchesMode(chain.id,paystackTestMode(),temporary));
  const card = issuer && compatible && Boolean(paystackKey && /^sk_(test|live)_/.test(paystackKey) && process.env.APP_URL);
  return {
    card, free:issuer && compatible, eth:issuer && compatible && !temporary && Boolean(process.env.ETH_TREASURY_ADDRESS),
    liveCard:card && Boolean(paystackKey?.startsWith('sk_live_')),
    livePaystackOnSepolia:card && temporary,
  };
}
