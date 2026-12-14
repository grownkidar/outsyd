import { appendFileSync,mkdirSync } from 'node:fs';
import { callTicketWorker } from './call-ticket-worker.mjs';

const directory = new URL('../.outsyd-local/',import.meta.url);
mkdirSync(directory,{recursive:true});
const live = process.argv.includes('--live-sepolia');
const log = new URL(live ? 'ticket-worker-live-sepolia.log' : 'ticket-worker.log',directory);

try {
  const paystack = process.env.PAYSTACK_SECRET_KEY?.trim() ?? '';
  const mode = live ? paystack.startsWith('sk_live_') && process.env.OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA==='1' : paystack.startsWith('sk_test_');
  if (process.env.NEXT_PUBLIC_CHAIN_ID?.trim()!=='84532' || !mode) {
    throw new Error('Base Sepolia worker and Paystack mode do not match.');
  }
  const origin = live ? 'http://127.0.0.1:3001' : 'http://127.0.0.1:3000';
  const status = await callTicketWorker(origin,process.env.CRON_SECRET?.trim(),84532);
  appendFileSync(log,`${new Date().toISOString()} ${status}\n`);
} catch (error) {
  appendFileSync(log,`${new Date().toISOString()} ${error.message}\n`);
  process.exitCode = 1;
}
