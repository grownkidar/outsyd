import 'server-only';
import { hasHostedDatabase,paystackTestMode } from './mode';

export function testPayoutsEnabled() {
  return process.env.OUTSYD_TEST_PAYOUT_REQUESTS==='1' && hasHostedDatabase() && paystackTestMode();
}

export function testTransfersEnabled() {
  return testPayoutsEnabled() && process.env.OUTSYD_PAYSTACK_TEST_TRANSFERS==='1';
}

export function isFinanceReviewer(did:string) {
  return (process.env.OUTSYD_FINANCE_ADMINS ?? '').split(',').some(account=>account.trim()===did);
}
