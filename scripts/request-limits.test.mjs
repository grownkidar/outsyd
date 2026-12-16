import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('request limits isolate accounts, workspaces and actions and recover at the next window', async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `);
    for (const file of readdirSync('supabase/migrations').filter(file => file.endsWith('.sql')).sort()) {
      await sql.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    }
    const member = 'did:privy:rate-test-member';
    const consume = async (did=member,isTest=true,action='image-upload') => {
      const { rows:[row] } = await sql.query('select public.outsyd_limit_request($1,$2,$3) as retry_after',[did,isTest,action]);
      return row.retry_after;
    };

    await sql.exec('set role anon');
    await assert.rejects(consume(),/permission denied/);
    await sql.exec('set role authenticated');
    await assert.rejects(consume(),/permission denied/);
    await assert.rejects(sql.query('select * from public.outsyd_request_limits'),/permission denied/);
    await sql.exec('set role service_role');
    await assert.rejects(consume(member,true,'unknown'),/Invalid request limit scope/);

    // Avoid crossing a real-time window boundary during the burst assertion.
    const remaining = 60-(Date.now()/1000)%60;
    if (remaining < 1) await new Promise(resolve => setTimeout(resolve,remaining*1000+50));
    const requests = await Promise.all(Array.from({length:15},() => consume()));
    assert.equal(requests.filter(value => value===0).length,12);
    assert.ok(requests.filter(Boolean).every(value => value>=1 && value<=60));
    assert.equal(await consume(member,false),0);
    assert.equal(await consume('did:privy:other-rate-member'),0);
    assert.equal(await consume(member,true,'check-in'),0);
    await sql.query("update public.outsyd_request_limits set window_number=window_number-1 where privy_did=$1 and is_test and action='image-upload'",[member]);
    assert.equal(await consume(),0);
  } finally {
    await sql.close();
  }
});
