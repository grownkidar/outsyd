export async function callTicketWorker(origin,secret,chainId) {
  if (!secret) throw new Error('The worker secret is missing.');
  const response = await fetch(new URL('/api/worker',origin),{
    method:'POST',headers:{Authorization:'Bearer '+secret,'X-Outsyd-Worker-Chain-Id':String(chainId)},
    redirect:'error',signal:AbortSignal.timeout(55000),
  }).catch(()=>null);
  if (!response) throw new Error('The Outsyd worker was unreachable.');
  if (!response.ok) throw new Error(`The Outsyd worker returned HTTP ${response.status}.`);
  const status = await response.json().catch(()=>null);
  if (status?.chainId!==chainId) throw new Error('The worker did not confirm the expected network.');
  return `payments=${status.checked} errors=${status.verificationErrors} mint=${status.mint} transfer=${status.transfer}`;
}
