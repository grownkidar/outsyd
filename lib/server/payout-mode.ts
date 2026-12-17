import 'server-only';
import { hasHostedDatabase,paystackTestMode } from './mode';

export function testPayoutsEnabled() {
  return process.env.OUTSYD_TEST_PAYOUT_REQUESTS==='1' && hasHostedDatabase() && paystackTestMode();
}

export function testTransfersEnabled() {
  return testPayoutsEnabled() && process.env.OUTSYD_PAYSTACK_TEST_TRANSFERS==='1';
}

export function livePayoutEnvironment() {
  return hasHostedDatabase() && Boolean(process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_live_'));
}

export function livePayoutsEnabled() {
  return process.env.OUTSYD_LIVE_PAYOUT_REQUESTS!=='0' && livePayoutEnvironment();
}

export function isFinanceReviewer(did:string) {
  return (process.env.OUTSYD_FINANCE_ADMINS ?? '').split(',').some(account=>account.trim()===did);
}
