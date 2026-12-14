import 'server-only';
import type { CheckoutAvailability } from '@/lib/catalog';
import { ticketRpcUrl } from './ticket-rpc';

export const hasHostedDatabase = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
export const localTestingEnabled = () => process.env.OUTSYD_LOCAL_TESTING === '1' && !hasHostedDatabase();
export const paystackTestMode = () => Boolean(process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_'));

export function checkoutAvailability(): CheckoutAvailability {
  const issuer = hasHostedDatabase() && Boolean(process.env.PRIVY_APP_SECRET && ticketRpcUrl() &&
    process.env.NFT_CONTRACT_ADDRESS && process.env.NFT_MINTER_PRIVATE_KEY && process.env.CRON_SECRET);
  const paystackKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  const card = issuer && Boolean(paystackKey && process.env.APP_URL);
  return {
    card, eth:issuer && Boolean(process.env.ETH_TREASURY_ADDRESS),
    liveCard:card && Boolean(paystackKey?.startsWith('sk_live_')),
  };
}
