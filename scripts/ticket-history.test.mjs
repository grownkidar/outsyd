import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('ticket lists page past 100 issued records and exclude incomplete checkouts in both workspaces',async()=>{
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
      update orders set status='paid', paid_at=created_at, payment_ref=id::text;
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet,created_at)
      select ('3'||substr(id::text,2))::uuid,id,1,'0x'||repeat('3',40),
        right(id::text,12)::integer::text,privy_did,wallet_address,created_at
      from orders where right(id::text,12) not in ('000000000130','000000000131');
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet,created_at)
      values ('30000000-0000-4000-8000-000000000130','20000000-0000-4000-8000-000000000130',1,'0x'||repeat('3',40),'130','did:privy:history','0x'||repeat('1',40),'2026-02-01T09:00:00Z'),
        ('30000000-0000-4000-8000-000000000131','20000000-0000-4000-8000-000000000131',1,'0x'||repeat('3',40),'131',null,'0x'||repeat('2',40),'2026-02-01T09:00:00Z');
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
    assert.equal(seen.at(-1),'30000000-0000-4000-8000-000000000001');
    assert.deepEqual((await history(false)).map(record=>record.id),['30000000-0000-4000-8000-000000000132']);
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
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet,created_at)
      values ('30000000-0000-4000-8000-000000000134','20000000-0000-4000-8000-000000000134',1,
        '0x'||repeat('3',40),'134','did:privy:history','0x'||repeat('1',40),'2026-01-01T09:01:00Z');
      update events set max_tickets_per_user=5 where slug='upcoming-test';
      insert into orders (id,ticket_type_id,privy_did,wallet_address,method,price_kobo,chain_id,created_at,expires_at,status,paid_at,payment_ref)
      values
        ('20000000-0000-4000-8000-000000000135','10000000-0000-4000-8000-000000000004','did:privy:history',
          '0x'||repeat('1',40),'card',5000,1,now()-interval '1 minute',now()+interval '10 minutes','pending',null,null),
        ('20000000-0000-4000-8000-000000000136','10000000-0000-4000-8000-000000000004','did:privy:history',
          '0x'||repeat('1',40),'card',5000,1,now()-interval '1 hour',now()-interval '10 minutes','pending',null,null),
        ('20000000-0000-4000-8000-000000000137','10000000-0000-4000-8000-000000000004','did:privy:history',
          '0x'||repeat('1',40),'card',5000,1,now()-interval '1 hour',now()-interval '10 minutes','payment_review',now(),'under-review'),
        ('20000000-0000-4000-8000-000000000138','10000000-0000-4000-8000-000000000002','did:privy:history',
          '0x'||repeat('1',40),'card',5000,1,now()-interval '1 minute',now()+interval '10 minutes','pending',null,null);
    `);
    const active = await database.query("select id from outsyd_member_ticket_index('did:privy:history','{}',true,null,null,101,true)");
    assert.deepEqual(active.rows,[{id:'30000000-0000-4000-8000-000000000134'}]);
    const unpaid = new Set(['135','136','137'].map(suffix=>'20000000-0000-4000-8000-000000000'+suffix));
    assert.ok(!(await history(true)).some(record=>unpaid.has(record.id)));
    await database.exec(`insert into member_ticket_removals (privy_did,is_test,item_id) values
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000134'),
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000129'),
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000132'),
      ('did:privy:history',true,'20000000-0000-4000-8000-000000000135');`);
    assert.deepEqual((await database.query("select id from outsyd_member_ticket_index('did:privy:history','{}',true,null,null,101,true)")).rows,[]);
    assert.ok(!(await history(true)).some(record=>record.id.endsWith('000000000129')));
    assert.deepEqual((await history(false)).map(record=>record.id),['30000000-0000-4000-8000-000000000132']);
    assert.equal((await database.query("select count(*)::int as count from orders where id='20000000-0000-4000-8000-000000000129'")).rows[0].count,1);
    const confirmedAfterLeaving = '20000000-0000-4000-8000-000000000135';
    const confirm = ()=>database.query(`select public.settle_outsyd_order($1,'paystack:confirmed-later',now(),
      '0x'||repeat('3',40),'135') as status`,[confirmedAfterLeaving]);
    assert.equal((await confirm()).rows[0].status,'paid');
    assert.equal((await confirm()).rows[0].status,'paid');
    assert.deepEqual((await history(true)).filter(record=>record.id===confirmedAfterLeaving).map(record=>record.id),[confirmedAfterLeaving]);
    assert.deepEqual((await database.query("select id from outsyd_member_ticket_index('did:privy:history','{}',true,null,null,101,true)")).rows,[{id:confirmedAfterLeaving}]);
    await database.exec('reset role; set role authenticated');
    await assert.rejects(database.query('select * from member_ticket_removals'),/permission denied/);
    await database.exec('set role service_role');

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
