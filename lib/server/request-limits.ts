import 'server-only';
import { db, RequestError } from './db';
import { localTestingEnabled, paystackTestMode } from './mode';

export async function limitRequest(did:string, action:string) {
  if (localTestingEnabled()) return;
  const { data, error } = await db().rpc('outsyd_limit_request', {
    p_did: did, p_test: paystackTestMode(), p_action: action,
  });
  if (error) throw error;
  if (typeof data !== 'number') throw new Error('Invalid request limit response');
  if (data > 0) throw new RequestError('Too many requests. Try again shortly.',429,data);
}
