import { z } from 'zod';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';
import { requireOrganizerAdmin } from '@/lib/server/promoter-registration';
import { readJson } from '@/lib/server/request-body';

const change = z.strictObject({active:z.boolean()});
const workspace = ()=>paystackTestMode() ? 'test' : 'live';
const missingMigration = (code:string)=>code==='PGRST205' || code==='42P01';

async function requireMaintenanceAdmin(request:Request) {
  const did = await authenticate(request);
  requireOrganizerAdmin(did);
  await requireActiveMember(did);
  if (!hasHostedDatabase()) throw new RequestError('Maintenance controls require a hosted database.',503);
  return did;
}

export function GET(request:Request) {
  return answer(async()=>{
    const admin = new URL(request.url).searchParams.get('view')==='admin';
    if (admin) await requireMaintenanceAdmin(request);
    const domain = workspace();
    if (!hasHostedDatabase()) return {active:false};
    const {data,error} = await db().from('workspace_maintenance').select('active').eq('domain',domain).maybeSingle();
    if (error && missingMigration(error.code)) {
      if (admin) throw new RequestError('Apply the workspace maintenance migration to use these controls.',503);
      return {active:false};
    }
    if (error) throw error;
    const active = data?.active ?? false;
    if (admin) return {active,domain};
    return active ? {active,beta:domain==='test'} : {active};
  });
}

export function PATCH(request:Request) {
  return answer(async()=>{
    const did = await requireMaintenanceAdmin(request);
    const parsed = change.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Choose whether to enable maintenance mode.',400);
    const domain = workspace();
    const {data,error} = await db().from('workspace_maintenance').upsert({
      domain,active:parsed.data.active,updated_by:did,updated_at:new Date().toISOString(),
    },{onConflict:'domain'}).select('active').single();
    if (error && missingMigration(error.code)) throw new RequestError('Apply the workspace maintenance migration to use these controls.',503);
    if (error) throw error;
    return {active:data.active,domain};
  });
}
