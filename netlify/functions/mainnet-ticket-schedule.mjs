import { mainnetWorkerConfig } from '../mainnet-worker-config.mjs';

export const config = {schedule:'* * * * *'};

export default async function scheduleMainnetTickets(_request,context) {
  const worker = mainnetWorkerConfig(context);
  if (!worker) return new Response(null,{status:204});

  const response = await fetch(new URL('/.netlify/functions/mainnet-ticket-work',worker.origin),{
    method:'POST',headers:{Authorization:'Bearer '+worker.secret},redirect:'error',signal:AbortSignal.timeout(12000),
  }).catch(()=>null);
  if (!response || response.status!==202) {
    throw new Error(`Netlify did not queue the Base Mainnet worker (${response?.status ?? 'unreachable'}).`);
  }
  return new Response(null,{status:204});
}
