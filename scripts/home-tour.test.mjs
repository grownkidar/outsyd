import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('tour rollout affects new profiles and a dismissal is private and workspace-specific',async()=>{
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    for (const name of ['20261213052459_outsyd_profiles','20261218102345_profile_home_tour']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`,import.meta.url),'utf8'));
      if (name.endsWith('outsyd_profiles')) {
        await db.query('insert into public.profiles (privy_did,details) values ($1,$2)',
          ['did:privy:existing',JSON.stringify({fullName:'Existing test profile',phone:'+2348000000000'})]);
      }
    }
    await db.exec('set role service_role');
    const profile = JSON.stringify({fullName:'New test profile',phone:'+2348000000000'});
    await db.query('insert into public.profiles (privy_did,details) values ($1,$2)',['did:privy:new',profile]);
    for (let retry=0;retry<2;retry++) {
      await db.query('update public.profiles set home_tour_test_seen=true where privy_did=$1 and home_tour_eligible and not home_tour_test_seen',['did:privy:new']);
    }
    await db.query(`insert into public.profiles (privy_did,details) values ($1,$2)
      on conflict (privy_did) do update set details=excluded.details`,['did:privy:new',profile]);
    const result = await db.query('select home_tour_eligible,home_tour_test_seen,home_tour_live_seen from public.profiles order by privy_did');
    assert.deepEqual(result.rows,[
      {home_tour_eligible:false,home_tour_test_seen:false,home_tour_live_seen:false},
      {home_tour_eligible:true,home_tour_test_seen:true,home_tour_live_seen:false},
    ]);
    await db.exec('reset role; set role anon;');
    await assert.rejects(db.query('select home_tour_eligible from public.profiles'),/permission denied/);
  } finally { await db.close(); }
});
