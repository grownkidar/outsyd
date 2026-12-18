import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { ticketMatches } from '../lib/ticket-view.ts';

test('ticket tabs filter by check-in, transfer and event timing before pagination in both workspaces',async()=>{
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
      insert into promoter_checkins (ticket_id,event_id,scanned_by)
      select ticket.id,tier.event_id,'did:privy:scanner' from tickets ticket
      join orders purchase on purchase.id=ticket.order_id join ticket_types tier on tier.id=purchase.ticket_type_id
      where ticket.token_id not in ('130','131');
    `);
    await database.exec('set role authenticated');
    await assert.rejects(database.query("select * from outsyd_member_ticket_history('did:privy:history','{}',true,null,null,25)"),/permission denied/);
    await assert.rejects(database.query("select * from outsyd_member_ticket_tab_index('did:privy:history','{}',true,null,null,25,true)"),/permission denied/);
    await database.exec('set role service_role');
    async function history(test, after, wallets = []) {
      return (await database.query('select id,at::text from outsyd_member_ticket_tab_index($1,$2,$3,$4,$5,25,false)',
        ['did:privy:history',wallets,test,after?.at ?? null,after?.id ?? null])).rows;
    }
    const legacy = await database.query("select id from outsyd_member_ticket_history('did:privy:history','{}',true,null,null,25)");
    assert.equal(legacy.rows[1].id,'30000000-0000-4000-8000-000000000130');
    const seen = [];
    let page = await history(true);
    assert.equal(page[0].id,'40000000-0000-4000-8000-000000000131');
    assert.equal(page[1].id,'30000000-0000-4000-8000-000000000129');
    while (page.length) {
      seen.push(...page.map(record=>record.id));
      page = await history(true,page.at(-1));
    }
    assert.equal(seen.length,130);
    assert.equal(new Set(seen).size,130);
    assert.equal(seen.at(-1),'30000000-0000-4000-8000-000000000001');
    assert.deepEqual((await history(false)).map(record=>record.id),['30000000-0000-4000-8000-000000000132']);
    assert.deepEqual((await history(true,undefined,['0x'+'2'.repeat(40)])).map(record=>record.id),seen.slice(0,25));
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
    const active = await database.query("select id from outsyd_member_ticket_tab_index('did:privy:history','{}',true,null,null,101,true)");
    assert.deepEqual(active.rows,[{id:'30000000-0000-4000-8000-000000000134'}]);
    assert.deepEqual((await history(true)).map(record=>record.id),seen.slice(0,25));
    await database.exec(`insert into member_ticket_removals (privy_did,is_test,item_id) values
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000134'),
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000129'),
      ('did:privy:history',true,'30000000-0000-4000-8000-000000000132'),
      ('did:privy:history',true,'20000000-0000-4000-8000-000000000135');`);
    assert.deepEqual((await database.query("select id from outsyd_member_ticket_tab_index('did:privy:history','{}',true,null,null,101,true)")).rows,[]);
    assert.ok(!(await history(true)).some(record=>record.id.endsWith('000000000129')));
    assert.deepEqual((await history(false)).map(record=>record.id),['30000000-0000-4000-8000-000000000132']);
    assert.equal((await database.query("select count(*)::int as count from orders where id='20000000-0000-4000-8000-000000000129'")).rows[0].count,1);
    const confirmedAfterLeaving = '20000000-0000-4000-8000-000000000135';
    const confirm = ()=>database.query(`select public.settle_outsyd_order($1,'paystack:confirmed-later',now(),
      '0x'||repeat('3',40),'135') as status`,[confirmedAfterLeaving]);
    assert.equal((await confirm()).rows[0].status,'paid');
    assert.equal((await confirm()).rows[0].status,'paid');
    assert.ok(!(await history(true)).some(record=>record.id===confirmedAfterLeaving));
    assert.deepEqual((await database.query("select id from outsyd_member_ticket_tab_index('did:privy:history','{}',true,null,null,101,true)")).rows,[{id:confirmedAfterLeaving}]);

    const member = 'did:privy:current';
    const ticket = index=>'30000000-0000-4000-8000-'+String(index).padStart(12,'0');
    const transfer = index=>'40000000-0000-4000-8000-'+String(index).padStart(12,'0');
    await database.exec(`
      update events set starts_at=now()-interval '15 minutes',ends_at=now()+interval '1 hour'
      where slug in ('upcoming-test','history-live');
      insert into orders (id,ticket_type_id,privy_did,wallet_address,method,price_kobo,chain_id,expires_at,status,paid_at,payment_ref)
      select ('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
        (case when i in (143,144) then '10000000-0000-4000-8000-000000000002' else '10000000-0000-4000-8000-000000000004' end)::uuid,
        'did:privy:current','0x'||repeat('1',40),'card',5000,1,now()+interval '10 minutes','paid',now(),'current-'||i
      from generate_series(139,146) i;
      insert into tickets (id,order_id,chain_id,contract_address,token_id,owner_did,owner_wallet,mint_hash,minted_at,revoked_at)
      select ('3'||substr(id::text,2))::uuid,id,1,'0x'||repeat('3',40),right(id::text,12)::integer::text,
        case right(id::text,3) when '142' then null when '145' then 'did:privy:recipient' else privy_did end,
        '0x'||repeat(case when right(id::text,3) in ('142','145') then '2' else '1' end,40),
        '0x'||lpad(right(id::text,3),64,'0'),now(),
        case when right(id::text,3) in ('140','146') then now() end
      from orders where payment_ref like 'current-%';
      insert into promoter_checkins (ticket_id,event_id,scanned_by)
      select ticket.id, purchase.ticket_type_id,'did:privy:scanner' from tickets ticket
      join orders purchase on purchase.id=ticket.order_id where ticket.token_id in ('139','144','146');
      insert into ticket_transfers (id,ticket_id,from_did,from_wallet,to_did,to_wallet,status,confirmed_at)
      values
        ('${transfer(141)}','${ticket(141)}','${member}','0x'||repeat('1',40),null,'0x'||repeat('2',40),'pending',null),
        ('${transfer(142)}','${ticket(142)}','did:privy:another','0x'||repeat('3',40),null,'0x'||repeat('2',40),'confirmed',now()),
        ('${transfer(145)}','${ticket(145)}','${member}','0x'||repeat('1',40),'did:privy:recipient','0x'||repeat('2',40),'confirmed',now());
    `);
    async function ticketTab(test,activeOnly,wallets=[]) {
      const result = await database.query('select id from outsyd_member_ticket_tab_index($1,$2,$3,null,null,101,$4)',
        [member,wallets,test,activeOnly]);
      return new Set(result.rows.map(record=>record.id));
    }
    assert.deepEqual(await ticketTab(true,true),new Set([ticket(141)]));
    assert.deepEqual(await ticketTab(true,true,['0x'+'2'.repeat(40)]),new Set([ticket(141),ticket(142)]));
    assert.deepEqual(await ticketTab(true,false),new Set([ticket(139),ticket(146),transfer(145)]));
    assert.deepEqual(await ticketTab(false,true),new Set([ticket(143)]));
    assert.deepEqual(await ticketTab(false,false),new Set([ticket(144)]));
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

test('ticket cards agree with the active and history rules, regardless of when a completed ticket’s event ends',()=>{
  const now = Date.parse('2026-12-18T15:00:00Z');
  const current = {status:'paid',tickets:{minted_at:null},ticket_types:{events:{
    starts_at:'2026-12-18T14:00:00Z',ends_at:'2026-12-18T16:00:00Z',
  }}};
  const ended = {...current,ticket_types:{events:{starts_at:'2026-12-17T14:00:00Z',ends_at:'2026-12-17T16:00:00Z'}}};
  for (const [order,active,history] of [
    [current,true,false],
    [{...current,transfer_pending:true},true,false],
    [{...current,received_transfer:{id:'received'}},true,false],
    [{...current,activated_at:'2026-12-18T14:10:00Z'},false,true],
    [{...current,sent_transfer:{ticket_id:'transferred'}},false,true],
    [ended,false,false],
    [{...ended,activated_at:'2026-12-17T14:10:00Z'},false,true],
    [{...ended,sent_transfer:{ticket_id:'transferred'}},false,true],
    [{...current,tickets:{revoked_at:'2026-12-18T14:10:00Z'}},false,false],
    [{...current,tickets:null},false,false],
    [{...current,status:'pending'},false,false],
  ]) {
    assert.equal(ticketMatches(order,'tickets',now),active);
    assert.equal(ticketMatches(order,'history',now),history);
  }
});
