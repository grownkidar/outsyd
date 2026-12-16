import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('ticket history pages past 100 records without mixing workspaces or ticket owners',async()=>{
  const database = new PGlite();
  try {
    await database.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `);
    for (const migration of readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort()) {
      await database.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
    }
    await database.exec(`
      insert into events (id,slug,title,description,starts_at,venue,city,category,image_url,is_test)
      values ('10000000-0000-4000-8000-000000000001','history-test','Test event','Sample',now(),'Venue','Lagos','Music','/cover.jpg',true),
        ('10000000-0000-4000-8000-000000000002','history-live','Live event','Sample',now(),'Venue','Lagos','Music','/cover.jpg',false);
      insert into ticket_types (id,event_id,name,price_kobo,capacity)
      select id,id,'Regular',5000,200 from events where slug in ('history-test','history-live');
      insert into orders (id,ticket_type_id,privy_did,wallet_address,method,price_kobo,chain_id,created_at,expires_at)
      select ('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
        case when i=132 then '10000000-0000-4000-8000-000000000002' else '10000000-0000-4000-8000-000000000001' end::uuid,
        case when i=133 then 'did:privy:another' else 'did:privy:history' end,
        '0x'||repeat('1',40),'card',5000,1,'2026-02-01T09:00:00Z','2026-02-01T09:20:00Z'
      from generate_series(1,133) as i;
      update orders set status='paid', paid_at=created_at, payment_ref=id::text
      where id in ('20000000-0000-4000-8000-000000000130','20000000-0000-4000-8000-000000000131');
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet)
      values ('30000000-0000-4000-8000-000000000130','20000000-0000-4000-8000-000000000130',1,'0x'||repeat('3',40),'130','did:privy:history','0x'||repeat('1',40)),
        ('30000000-0000-4000-8000-000000000131','20000000-0000-4000-8000-000000000131',1,'0x'||repeat('3',40),'131',null,'0x'||repeat('2',40));
      insert into ticket_transfers (id,ticket_id,from_did,from_wallet,to_wallet,to_did,status,confirmed_at)
      values ('40000000-0000-4000-8000-000000000130','30000000-0000-4000-8000-000000000130',
          'did:privy:another','0x'||repeat('3',40),'0x'||repeat('1',40),'did:privy:history','confirmed','2026-02-02T09:00:00Z'),
        ('40000000-0000-4000-8000-000000000131','30000000-0000-4000-8000-000000000131',
          'did:privy:history','0x'||repeat('1',40),'0x'||repeat('2',40),null,'confirmed','2026-02-03T09:00:00Z');
    `);
    await database.exec('set role authenticated');
    await assert.rejects(database.query("select * from outsyd_member_ticket_history('did:privy:history','{}',true,null,null,25)"),/permission denied/);
    await database.exec('set role service_role');
    async function history(test, after, wallets = []) {
      return (await database.query('select id,at::text from outsyd_member_ticket_history($1,$2,$3,$4,$5,25)',
        ['did:privy:history',wallets,test,after?.at ?? null,after?.id ?? null])).rows;
    }
    const seen = [];
    let page = await history(true);
    assert.equal(page[0].id,'40000000-0000-4000-8000-000000000131');
    assert.equal(page[1].id,'30000000-0000-4000-8000-000000000130');
    while (page.length) {
      seen.push(...page.map(record=>record.id));
      page = await history(true,page.at(-1));
    }
    assert.equal(seen.length,131);
    assert.equal(new Set(seen).size,131);
    assert.equal(seen.at(-1),'20000000-0000-4000-8000-000000000001');
    assert.deepEqual((await history(false)).map(record=>record.id),['20000000-0000-4000-8000-000000000132']);
    assert.equal((await history(true,undefined,['0x'+'2'.repeat(40)]))[1].id,'30000000-0000-4000-8000-000000000131');
    await database.exec(`
      insert into events (id,slug,title,description,starts_at,venue,city,category,image_url,is_test)
      values ('10000000-0000-4000-8000-000000000004','upcoming-test','Upcoming ticket','Sample',now()+interval '2 days',
        'Venue','Lagos','Music','/cover.jpg',true);
      insert into ticket_types (id,event_id,name,price_kobo,capacity)
      values ('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','Regular',5000,200);
      insert into orders (id,ticket_type_id,privy_did,wallet_address,method,price_kobo,chain_id,created_at,expires_at,status,paid_at,payment_ref)
      values ('20000000-0000-4000-8000-000000000134','10000000-0000-4000-8000-000000000004','did:privy:history',
        '0x'||repeat('1',40),'card',5000,1,'2026-01-01T09:00:00Z','2026-01-01T09:20:00Z','paid','2026-01-01T09:01:00Z','older-usable');
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet)
      values ('30000000-0000-4000-8000-000000000134','20000000-0000-4000-8000-000000000134',1,
        '0x'||repeat('3',40),'134','did:privy:history','0x'||repeat('1',40));
    `);
    const active = await database.query("select id from outsyd_member_ticket_index('did:privy:history','{}',true,null,null,101,true)");
    assert.deepEqual(active.rows,[{id:'30000000-0000-4000-8000-000000000134'}]);

    const changeState = (test,action)=>database.query('select outsyd_change_member_state($1,$2,$3) as changed',
      ['did:privy:history',test,action]).then(result=>result.rows[0].changed);
    const account = ()=>database.query(`select read_through is not null as live_read,test_read_through is not null as test_read,
      outsyd_member_deactivated(privy_did,false) as live_paused,outsyd_member_deactivated(privy_did,true) as test_paused
      from member_settings where privy_did='did:privy:history'`).then(result=>result.rows[0]);
    assert.equal(await changeState(true,'read'),true);
    assert.equal(await changeState(true,'deactivate'),true);
    assert.deepEqual(await account(),{live_read:false,test_read:true,live_paused:false,test_paused:true});
    assert.equal(await changeState(true,'read'),false);
    assert.equal(await changeState(false,'read'),true);
    assert.equal(await changeState(false,'deactivate'),true);
    assert.equal(await changeState(true,'reactivate'),true);
    assert.deepEqual(await account(),{live_read:true,test_read:true,live_paused:true,test_paused:false});
    assert.deepEqual((await database.query("select merge_outsyd_member_preferences('did:privy:history','{\"tickets\":true}',true) as settings")).rows[0].settings,{tickets:true});
  } finally {
    await database.close();
  }
});
