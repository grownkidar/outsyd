import { callTicketWorker } from './call-ticket-worker.mjs';

try {
  const origin = URL.parse(process.env.OUTSYD_MAINNET_WORKER_ORIGIN ?? '');
  if (origin?.protocol!=='https:' || origin.username || origin.password || origin.pathname!=='/' || origin.search || origin.hash) {
    throw new Error('Set OUTSYD_MAINNET_WORKER_ORIGIN to the production HTTPS origin.');
  }
  const status = await callTicketWorker(origin,process.env.OUTSYD_MAINNET_CRON_SECRET?.trim(),8453);
  console.log(status);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
