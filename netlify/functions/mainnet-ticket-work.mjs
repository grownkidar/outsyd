import { timingSafeEqual } from 'node:crypto';
import { callTicketWorker } from '../../scripts/call-ticket-worker.mjs';
import { mainnetWorkerConfig } from '../mainnet-worker-config.mjs';

export const config = {background:true,method:'POST'};

export default async function runMainnetTickets(request,context) {
  if (request.method!=='POST') return;
  const worker = mainnetWorkerConfig(context);
  if (!worker) return;

  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer '+worker.secret);
  if (actual.length!==expected.length || !timingSafeEqual(actual,expected)) return;

  console.log(await callTicketWorker(worker.origin,worker.secret,worker.chainId));
}
