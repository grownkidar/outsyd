import 'server-only';
import { createHmac,timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { linkedWallet } from './auth';
import { db,RequestError,required,ticketWorkspaceJoin } from './db';
import { paystackTestMode } from './mode';

const payload = z.object({ticket:z.uuid(),wallet:z.string().regex(/^0x[0-9a-f]{40}$/),transfer:z.uuid().nullable(),exp:z.number().int().positive().max(8640000000000000)});
function secret() {
  const value = required('TICKET_ENTRY_SECRET');
  if (value.length < 32 || value === process.env.CRON_SECRET?.trim()) {
    throw new Error('Configure a distinct TICKET_ENTRY_SECRET of at least 32 characters.');
  }
  return value;
}
const signature = (value:string) => createHmac('sha256',secret()).update(value).digest();

export async function newEntryCode(did:string,id:string) {
  const {data,error} = await db().from('tickets')
    .select(`id,owner_did,owner_wallet,minted_at,revoked_at,promoter_checkins(checked_in_at),ticket_transfers(id,status,confirmed_at),${ticketWorkspaceJoin}`)
    .eq('id',id).eq('orders.ticket_types.events.is_test',paystackTestMode()).maybeSingle();
  if (error) throw error;
  if (!data?.minted_at || (data.owner_did && data.owner_did!==did)) throw new RequestError('This ticket is unavailable.',404);
  if (!data.owner_did) await linkedWallet(did,data.owner_wallet);
  if (data.revoked_at) throw new RequestError('This ticket has been refunded.',409);
  if ((data.promoter_checkins as unknown as {checked_in_at:string}|null)?.checked_in_at) {
    throw new RequestError('This ticket is already activated.',409);
  }
  if (data.ticket_transfers.some((transfer)=>transfer.status==='pending')) throw new RequestError('This ticket has a transfer in progress.',409);
  const confirmed = data.ticket_transfers.filter((transfer)=>transfer.status==='confirmed' && transfer.confirmed_at)
    .sort((a,b)=>String(b.confirmed_at).localeCompare(String(a.confirmed_at)));
  const expiresAt = Date.now()+120000;
  const body = Buffer.from(JSON.stringify({ticket:id,wallet:data.owner_wallet,transfer:confirmed[0]?.id ?? null,exp:expiresAt})).toString('base64url');
  return {code:'outsyd-entry.'+body+'.'+signature(body).toString('base64url'),expiresAt};
}

export function verifyEntryCode(code:string) {
  const [prefix,body,mac,...rest] = code.split('.');
  if (prefix!=='outsyd-entry' || !/^[a-zA-Z0-9_-]{1,350}$/.test(body ?? '') ||
    !/^[a-zA-Z0-9_-]{43}$/.test(mac ?? '') || rest.length ||
    !timingSafeEqual(Buffer.from(mac,'base64url'),signature(body))) throw new RequestError('This ticket code is invalid.',400);
  const ticket = payload.safeParse(JSON.parse(Buffer.from(body,'base64url').toString('utf8')));
  if (!ticket.success) throw new RequestError('This ticket code is invalid.',400);
  return ticket.data;
}
