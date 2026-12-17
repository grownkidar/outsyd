import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { ticketTierAt } from '../lib/ticket-sale.ts';

test('the displayed ticket price and availability change at the cutoff instant',()=>{
  const sales_cutoff_at = '2027-12-15T00:00:00+01:00';
  const deadline = Date.parse(sales_cutoff_at);
  const tier = {price_kobo:500000,sales_cutoff_at,late_price_kobo:700000};
  assert.equal(ticketTierAt(tier,deadline-1).price_kobo,500000);
  assert.equal(ticketTierAt(tier,deadline).price_kobo,700000);
  assert.equal(ticketTierAt({...tier,late_price_kobo:null},deadline),null);
  assert.equal(ticketTierAt({price_kobo:500000},deadline).price_kobo,500000);
});

test('scheduled paid tiers price reservations, preserve checkout totals, and enforce deadlines and plan access',async()=>{
  const db = new PGlite();
  const wallet = '0x'+'1'.repeat(40);
  const details = {title:'December show',slug:'december-scheduled-show',description:'A scheduled price example.',
    starts_at:new Date(Date.now()+2*86400000).toISOString(),ends_at:new Date(Date.now()+3*86400000).toISOString(),
    venue:'Main Hall',city:'Lagos',category:'Music',image_url:'/assets/hero.jpg',published:true,max_tickets_per_user:3};
  const future = new Date(Date.now()+3600000).toISOString();
  const past = new Date(Date.now()-3600000).toISOString();
  const tiers = cutoff=>[
    {name:'Regular',price_kobo:500000,capacity:40,active:true,eth_wei:null,sales_cutoff_at:cutoff,late_price_kobo:700000},
    {name:'VIP',price_kobo:800000,capacity:30,active:true,eth_wei:null,sales_cutoff_at:cutoff,late_price_kobo:null},
  ];
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
    for (const migration of readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort()) {
      await db.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
    }
    const register = (did,domain,slug)=>db.query("select outsyd_submit_organizer($1,$2,$3,'Lagos',$4)",
      [did,domain,slug,{name:slug,description:'A sample December organizer.'}]);
    const save = (did,domain,event,items,customerLimit=3)=>db.query('select outsyd_save_promoter_event($1,$2,$3,$4,$5) as id',
      [did,domain,event,{...details,slug:details.slug+'-'+did.split(':').at(-1),max_tickets_per_user:customerLimit},JSON.stringify(items)]).then(result=>result.rows[0].id);
    for (const [domain,plan] of [['test','basic'],['live','premium']]) {
      const promoter = 'did:privy:'+plan+'-schedule';
      await db.exec('reset role');
      await register(promoter,domain,plan+'_schedule');
      await db.query("insert into pro_premium_access_grants(privy_did,domain,plan,expires_at,reason) values ($1,$2,$3,now()+interval '7 days','Schedule fixture')",[promoter,domain,plan]);
      await db.exec('set role service_role');
      const event = await save(promoter,domain,null,tiers(future));
      const {rows} = await db.query('select id,name from ticket_types where event_id=$1',[event]);
      const regular = rows.find(tier=>tier.name==='Regular').id;
      const vip = rows.find(tier=>tier.name==='VIP').id;
      const hold = randomUUID();
      const reserve = (order,tier,price,finance=false)=>db.query(`select * from
        outsyd_reserve_quoted_ticket_order($1,$2,$3,$4,'card',84532,null,1,null,$5,$6,$7)`,
      [order,tier,'did:privy:buyer-'+domain,wallet,domain,finance,price]).then(result=>result.rows[0]);
      assert.equal((await reserve(hold,regular,500000)).price_kobo,500000);
      assert.ok(Date.parse((await reserve(randomUUID(),vip,800000)).expires_at)<=Date.parse(future));
      await assert.rejects(save(promoter,domain,event,tiers(details.starts_at)),/price increase before/);
      await save(promoter,domain,event,tiers(past));
      assert.equal((await reserve(hold,regular,700000)).price_kobo,500000);
      const stale = randomUUID();
      await assert.rejects(reserve(stale,regular,500000),/ticket price changed/);
      assert.deepEqual((await db.query('select id from orders where id=$1',[stale])).rows,[]);
      await assert.rejects(reserve(randomUUID(),vip,800000),/tier have closed/);
      const newOrder = await reserve(randomUUID(),regular,700000,true);
      assert.equal(newOrder.price_kobo,700000);
      assert.equal((await db.query('select paid_kobo from ticket_finance_orders where order_id=$1',[newOrder.id])).rows[0].paid_kobo,700000);
    }
    await register('did:privy:free-schedule','test','free_schedule');
    await db.query("select outsyd_select_free_plan('did:privy:free-schedule','test')");
    await assert.rejects(save('did:privy:free-schedule','test',null,[{...tiers(future)[0],price_kobo:5000,late_price_kobo:7000}],1),/Scheduling ticket sales requires/);

    const freeTier = (name,capacity)=>({name,price_kobo:0,capacity,active:true,eth_wei:null});
    const contract = '0x'+'2'.repeat(40);
    const claim = (id,tier,did,domain,quantity=1,contractAddress=contract)=>db.query(
      'select outsyd_claim_free_tickets($1,$2,$3,$4,$5,$6,84532,$7) as id',[id,tier,did,wallet,quantity,domain,contractAddress]);
    const getTier = (event,name)=>db.query('select id from ticket_types where event_id=$1 and name=$2',[event,name]).then(result=>result.rows[0].id);
    const freeEvent = await save('did:privy:free-schedule','test',null,[freeTier('Regular',1),freeTier('VIP',3)],1);
    const freeRegular = await getTier(freeEvent,'Regular');
    const freeVip = await getTier(freeEvent,'VIP');
    const booking = randomUUID();
    const buyer = 'did:privy:free-buyer';
    await assert.rejects(claim(booking,freeRegular,buyer,'live'),/unavailable in this workspace/);
    assert.equal((await claim(booking,freeRegular,buyer,'test')).rows[0].id,booking);
    assert.equal((await claim(booking,freeRegular,buyer,'test')).rows[0].id,booking);
    await assert.rejects(claim(booking,freeRegular,'did:privy:another','test'),/reference is already in use/);
    await assert.rejects(claim(randomUUID(),freeVip,buyer,'test'),/account has reached/);
    await assert.rejects(claim(randomUUID(),freeRegular,'did:privy:another','test'),/sold out/);
    assert.deepEqual((await db.query('select method,status,price_kobo,checkout_url from orders where id=$1',[booking])).rows,
      [{method:'free',status:'paid',price_kobo:0,checkout_url:null}]);
    assert.deepEqual((await db.query('select id,token_id from tickets where order_id=$1',[booking])).rows,
      [{id:booking,token_id:BigInt('0x'+booking.replaceAll('-','')).toString()}]);

    const premium = 'did:privy:premium-schedule';
    const premiumEvent = (await db.query('select id from events where promoter_did=$1',[premium])).rows[0].id;
    await save(premium,'live',premiumEvent,[
      {...freeTier('Regular',40),sales_cutoff_at:future,late_price_kobo:700000},
      {...tiers(future)[1],sales_cutoff_at:null},
      {...freeTier('VVIP',3),sales_cutoff_at:past},
    ]);
    const liveRegular = await getTier(premiumEvent,'Regular');
    const liveVip = await getTier(premiumEvent,'VIP');
    const lateFreeTier = await getTier(premiumEvent,'VVIP');
    await assert.rejects(claim(randomUUID(),liveVip,buyer,'live'),/ticket price changed/);
    await assert.rejects(claim(randomUUID(),lateFreeTier,buyer,'live'),/have closed/);
    await db.query("update events set venue='Undisclosed' where id=$1",[premiumEvent]);
    await db.query("select outsyd_set_ticket_venue($1,'live',$2,'Ticket holders’ entrance')",[premium,premiumEvent]);
    const bulk = randomUUID();
    await assert.rejects(claim(bulk,liveRegular,buyer,'live',2,'invalid-contract'),/tickets_contract_address_check/);
    assert.deepEqual((await db.query('select id from orders where id=$1',[bulk])).rows,[]);
    await claim(bulk,liveRegular,buyer,'live',2);
    await claim(bulk,liveRegular,buyer,'live',2);
    assert.equal((await db.query('select count(*)::integer as total from tickets where order_id=$1',[bulk])).rows[0].total,2);
    assert.deepEqual((await db.query("select venue from outsyd_member_ticket_venues($1,array[$2::uuid],'{}'::text[])",[buyer,bulk])).rows,
      [{venue:'Ticket holders’ entrance'}]);
    assert.deepEqual((await db.query("select venue from outsyd_member_ticket_venues($1,array[$2::uuid],'{}'::text[])",['did:privy:another',bulk])).rows,[]);
    await db.query("insert into workspace_maintenance(domain,active,updated_by) values('live',true,$1)",[premium]);
    await assert.rejects(claim(randomUUID(),liveRegular,'did:privy:another','live'),/paused while Outsyd is in maintenance/);
    await db.query("update workspace_maintenance set active=false where domain='live'");
    await db.query('update ticket_types set sales_cutoff_at=$1 where id=$2',[past,liveRegular]);
    await claim(bulk,liveRegular,buyer,'live',2);
    await assert.rejects(claim(randomUUID(),liveRegular,'did:privy:another','live'),/ticket price changed/);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(db.query("select outsyd_reserve_quoted_ticket_order(null,null,null,null,null,null,null,null,null,null,false,null)"),/permission denied/);
    await assert.rejects(claim(randomUUID(),freeVip,buyer,'test'),/permission denied/);
  } finally { await db.close(); }
});
