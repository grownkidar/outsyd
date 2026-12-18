import 'server-only';
import { db } from './db';
import { localDb } from './local-db';
import { hasHostedDatabase, localTestingEnabled, paystackTestMode } from './mode';

const seenColumn = () => paystackTestMode() ? 'home_tour_test_seen' : 'home_tour_live_seen';

export async function homeTourPending(did:string) {
  if (localTestingEnabled()) return localDb().prepare('select seen from profile_home_tours where privy_did=?').get(did)?.seen===0;
  if (!hasHostedDatabase()) return false;
  const {data,error} = await db().from('profiles').select('privy_did').eq('privy_did',did)
    .eq('home_tour_eligible',true).eq(seenColumn(),false).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function dismissHomeTour(did:string) {
  if (localTestingEnabled()) {
    localDb().prepare('update profile_home_tours set seen=1 where privy_did=? and seen=0').run(did);
  } else if (hasHostedDatabase()) {
    const column = seenColumn();
    const {error} = await db().from('profiles').update({[column]:true}).eq('privy_did',did)
      .eq('home_tour_eligible',true).eq(column,false);
    if (error) throw error;
  }
}
