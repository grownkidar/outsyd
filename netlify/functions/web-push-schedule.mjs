export const config = {schedule:'* * * * *'};

export default async function scheduleWebPush(_request,context) {
  const env = globalThis.Netlify.env;
  const secret = env.get('OUTSYD_WEB_PUSH_CRON_SECRET')?.trim();
  if (context.deploy.context!=='production' || !secret || !env.get('OUTSYD_WEB_PUSH_PUBLIC_KEY') || !env.get('OUTSYD_WEB_PUSH_PRIVATE_KEY')) {
    return new Response(null,{status:204});
  }
  const origin = URL.parse(env.get('APP_URL')?.trim() ?? '');
  if (origin?.protocol!=='https:' || origin.username || origin.password || origin.pathname!=='/' || origin.search || origin.hash) {
    throw new Error('Set APP_URL to the Outsyd deployment HTTPS origin.');
  }
  const response = await fetch(new URL('/api/push/deliver',origin),{
    method:'POST',headers:{Authorization:'Bearer '+secret},redirect:'error',signal:AbortSignal.timeout(25000),
  }).catch(()=>null);
  if (!response?.ok) throw new Error(`Outsyd push delivery was unavailable (${response?.status ?? 'unreachable'}).`);
  const result = await response.json();
  if (!Number.isInteger(result?.failures) || result.failures<0) throw new Error('Outsyd push delivery returned an invalid summary.');
  if (result.failures>0) throw new Error(`Outsyd push delivery failed for ${result.failures} of ${result.checked} checked subscriptions.`);
  return new Response(null,{status:204});
}
