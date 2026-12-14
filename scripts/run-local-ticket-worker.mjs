import { appendFileSync,mkdirSync } from 'node:fs';
import { callTicketWorker } from './call-ticket-worker.mjs';

const directory = new URL('../.outsyd-local/',import.meta.url);
mkdirSync(directory,{recursive:true});
const log = new URL('ticket-worker.log',directory);

try {
  if (process.env.NEXT_PUBLIC_CHAIN_ID?.trim() !== '84532' || !process.env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_')) {
    throw new Error('Expected Base Sepolia and Paystack test mode.');
  }
  const status = await callTicketWorker('http://127.0.0.1:3000',process.env.CRON_SECRET?.trim(),84532);
  appendFileSync(log,`${new Date().toISOString()} ${status}\n`);
} catch (error) {
  appendFileSync(log,`${new Date().toISOString()} ${error.message}\n`);
  process.exitCode = 1;
}
