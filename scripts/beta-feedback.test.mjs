import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('beta feedback is private, stores the username, and handles retries and rate limits', async()=>{
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.profiles (privy_did text primary key);
      insert into public.profiles values ('did:privy:feedback-member'), ('did:privy:other-member');
    `);
    const file = readdirSync('supabase/migrations').find(name=>name.endsWith('_beta_feedback.sql'));
    assert.ok(file);
    await sql.exec(readFileSync('supabase/migrations/'+file,'utf8'));

    const member = 'did:privy:feedback-member';
    const submit = async (id, author=member, message='  The lineup looks good.  ')=>{
      const {rows:[row]} = await sql.query('select public.outsyd_submit_beta_feedback($1,$2,$3,$4,$5) as submitted',
        [author,id,'test_member','suggestion',message]);
      return row.submitted;
    };

    for (const role of ['anon','authenticated']) {
      await sql.exec('set role '+role);
      await assert.rejects(submit(randomUUID()),/permission denied/);
      await assert.rejects(sql.query('select * from public.beta_feedback'),/permission denied/);
    }

    await sql.exec('set role service_role');
    const requestId = randomUUID();
    assert.equal(await submit(requestId),true);
    assert.equal(await submit(requestId),true);
    const {rows} = await sql.query('select username,kind,message from public.beta_feedback');
    assert.deepEqual(rows,[{username:'test_member',kind:'suggestion',message:'The lineup looks good.'}]);
    await assert.rejects(submit(randomUUID(),member,' '.repeat(10)),/check constraint/);
    const results = await Promise.all(Array.from({length:5},()=>submit(randomUUID())));
    assert.equal(results.filter(Boolean).length,4);
    assert.equal(await submit(requestId),true);
    assert.equal(await submit(randomUUID(),'did:privy:other-member'),true);
  } finally { await sql.close(); }
});
