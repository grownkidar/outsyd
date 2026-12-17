import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { compileTicket } from './compile.mjs';
import { cityFeaturedEvents,recommendedEvents } from '../lib/event-discovery.ts';
import { ticketChainMatchesMode,ticketExplorer } from '../lib/ticket-chains.ts';
import { resolveTicketRpc } from '../lib/ticket-rpc.ts';
import { receivedTicketId,ticketCountdownStart } from '../lib/ticket-view.ts';

test('Alchemy RPC follows the configured Base network and preserves explicit RPC settings',()=>{
  assert.equal(resolveTicketRpc(8453,undefined,'test-key'),'https://base-mainnet.g.alchemy.com/v2/test-key');
  assert.equal(resolveTicketRpc(84532,undefined,'test-key'),'https://base-sepolia.g.alchemy.com/v2/test-key');
  assert.equal(resolveTicketRpc(84532,'https://rpc.example','test-key'),'https://rpc.example');
  assert.equal(resolveTicketRpc(11155111,undefined,'test-key'),undefined);
  assert.equal(resolveTicketRpc(84532,undefined,' '),undefined);
});

test('Event countdowns follow purchased tickets from the opted-in event',()=>{
  const starts = '2027-02-20T18:00:00.000Z';
  const eligible = {method:'card',status:'paid',tickets:{minted_at:null},ticket_types:{events:{countdown_enabled:true,starts_at:starts}}};
  assert.equal(ticketCountdownStart(eligible),starts);
  assert.equal(ticketCountdownStart({...eligible,method:'eth',received_transfer:{id:'transfer'}}),starts);
  assert.equal(ticketCountdownStart({...eligible,ticket_types:{events:{starts_at:starts}}}),undefined);
  assert.equal(ticketCountdownStart({...eligible,status:'pending',tickets:null}),undefined);
  assert.equal(ticketCountdownStart({...eligible,method:'grant'}),undefined);
  assert.equal(ticketCountdownStart({...eligible,sent_transfer:{ticket_id:'ticket'}}),undefined);
  assert.equal(ticketCountdownStart({...eligible,activated_at:'2027-02-20T17:00:00.000Z'}),undefined);
});

test('Only received tickets awaiting a view can contribute to the Tickets badge',()=>{
  const now = Date.parse('2027-01-01T00:00:00Z');
  const ticket = {id:'ticket',method:'card',status:'paid',tickets:{minted_at:'2027-01-01T00:00:00Z'},
    ticket_types:{events:{starts_at:'2027-01-02T00:00:00Z'}}};
  assert.equal(receivedTicketId(ticket,now),undefined);
  assert.equal(receivedTicketId({...ticket,method:'grant'},now),'ticket');
  const received = {...ticket,received_transfer:{id:'new-transfer'}};
  assert.equal(receivedTicketId(received,now),'new-transfer');
  assert.equal(receivedTicketId({...received,sent_transfer:{ticket_id:'ticket'}},now),undefined);
  assert.equal(receivedTicketId({...received,activated_at:'2027-01-01T00:00:00Z'},now),undefined);
  assert.equal(receivedTicketId({...received,tickets:{minted_at:null}},now),undefined);
  assert.equal(receivedTicketId(received,Date.parse('2027-01-03T00:00:00Z')),undefined);
});

test('Home ranks private interests and fills only eligible city placements',()=>{
  const now = Date.parse('2027-01-01T00:00:00Z');
  const event = (slug,day,values={})=>({id:slug,slug,title:'An Outsyd event',city:'Lagos',venue:'Event hall',
    category:'Music',description:'A full event description for testing.',image_url:'/assets/cover.jpg',
    starts_at:`2027-01-${day}T18:00:00Z`,featured:true,featurePriority:1,hasAvailableTickets:true,ticket_types:[{}],...values});
  const listings = [event('premium-early','02'),event('editorial','08',{featurePriority:2,category:'Culture'}),
    event('premium-late','05'),event('sold-out','02',{featurePriority:2,hasAvailableTickets:false}),
    event('test','02',{featurePriority:2,is_test:true}),event('no-cover','02',{image_url:'/assets/hero.jpg'}),
    event('abuja','03',{city:'Abuja',featurePriority:2}),event('ordinary','02',{category:'Tech',featured:false,featurePriority:0})];
  assert.deepEqual(cityFeaturedEvents(listings,'lagos',false,now).map(item=>item.id),['editorial','premium-early','premium-late']);
  const rated = listings.map(item=>item.id==='premium-late' ? {...item,ratings_enabled:true,communityRating:4.8,ratingCount:12}
    : item.id==='premium-early' ? {...item,ratings_enabled:false,communityRating:5,ratingCount:20} : item);
  assert.deepEqual(cityFeaturedEvents(rated,'lagos',false,now).map(item=>item.id),['editorial','premium-late','premium-early']);
  assert.deepEqual(cityFeaturedEvents(listings,'Abuja',false,now).map(item=>item.id),['abuja']);
  assert.equal(recommendedEvents(listings,['Tech'],[],now)[0].id,'ordinary');
  assert.equal(recommendedEvents(listings,[],[{category:'culture',searched_at:new Date(now).toISOString()}],now)[0].id,'editorial');
  assert.ok(!recommendedEvents(listings,[],[],now).some(item=>item.id==='sold-out'));
  assert.equal(ticketChainMatchesMode(8453,false),true);
  assert.equal(ticketChainMatchesMode(84532,false),false);
  assert.equal(ticketChainMatchesMode(84532,false,true),true);
  assert.equal(ticketChainMatchesMode(11155111,false,true),false);
  assert.equal(ticketChainMatchesMode(8453,true,true),false);
  assert.equal(ticketExplorer(8453,'0xabc','42').url,'https://basescan.org/nft/0xabc/42');
  assert.equal(ticketExplorer(11155111,'0xabc','42').name,'Etherscan');
});

test('Pro entitlements follow verified payments and scope promoter actions and check-in', async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `);
    for (const file of readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')).sort()) {
      await sql.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    }
    const basic = 'did:privy:basic';
    const premium = 'did:privy:premium';
    const staff = 'did:privy:staff';
    const basicCheckout = randomUUID();
    const premiumCheckout = randomUUID();
    const reserve = (id,did,plan,amount)=>sql.query(`
      select (outsyd_reserve_pro_checkout($1,$2,$3,'monthly','PLN_test','test',$4,$5)).id
    `,[id,did,plan,`${plan}@example.com`,amount]);
    const pay = (id,reference,amount,days=31,sub=null)=>sql.query(`
      select outsyd_settle_pro_payment($1,$2,$3,now(),now()+make_interval(days=>$4),'CUS_test',123,$5,null) as paid
    `,[id,reference,amount,days,sub]);
    const entitlement = async (did,domain='test')=>(await sql.query('select outsyd_pro_plan($1,$2) as plan',[did,domain])).rows[0].plan;
    const today = Date.now();
    const eventDetails = {slug:'pro-test-event',title:'Pro test event',description:'A promoter event used for database tests.',
      starts_at:new Date(today+7*86400000).toISOString(),ends_at:new Date(today+8*86400000).toISOString(),
      venue:'Event hall',city:'Lagos',category:'Music',image_url:'/assets/hero.jpg',published:true,max_tickets_per_user:1};
    const tickets = JSON.stringify([{name:'Regular',price_kobo:10000,capacity:5,eth_wei:null,active:true}]);
    const save = (did,details,id=null,tiers=tickets)=>sql.query('select outsyd_save_promoter_event($1,\'test\',$2,$3,$4) as id',[did,id,details,tiers]);
    const register = (did,slug,domain='test')=>sql.query(
      "select outsyd_submit_organizer($1,$4,$2,'Lagos',$3)",
      [did,slug,{name:slug,description:'An organizer description for testing.'},domain]);
    const review = (did,status,actor='did:privy:admin')=>sql.query(
      "select outsyd_review_organizer($1,$2,'test',$3,'Test review')",[actor,did,status]);
    const badge = async (did,domain='test')=>(await sql.query('select outsyd_promoter_badge($1,$2) as badge',[did,domain])).rows[0].badge;
    await sql.exec('set role service_role');
    assert.equal((await reserve(basicCheckout,basic,'basic',500000)).rows[0].id,basicCheckout);
    assert.equal((await reserve(randomUUID(),basic,'basic',500000)).rows[0].id,basicCheckout);
    await assert.rejects(reserve(randomUUID(),basic,'premium',1000000),/Resume your existing/);
    assert.equal(await entitlement(basic),null);
    await assert.rejects(save(basic,eventDetails),/active Pro plan/);
    await assert.rejects(pay(basicCheckout,'outsyd-pro-'+basicCheckout,1),/did not match/);
    assert.equal((await pay(basicCheckout,'outsyd-pro-'+basicCheckout,500000)).rows[0].paid,true);
    assert.equal(await entitlement(basic),'basic');
    assert.equal(await entitlement(basic,'live'),null);
    await assert.rejects(save(basic,eventDetails),/active Pro plan/);
    await register(basic,'basic');
    await assert.rejects(review(basic,'approved',basic),/Another reviewer/);
    assert.equal(await badge(basic),'early_access_basic');
    await register(premium,'premium');
    const free = 'did:privy:free';
    const chooseFree = (did)=>sql.query("select outsyd_select_free_plan($1,'test')",[did]);
    await assert.rejects(chooseFree(free),/Register as a promoter/);
    await register(free,'free_user');
    await assert.rejects(save(free,{...eventDetails,published:false},null,'[]'),/active Pro plan/);
    await review(free,'suspended');
    await review(free,'approved');
    await assert.rejects(save(free,{...eventDetails,published:false},null,'[]'),/active Pro plan/);
    await chooseFree(free);
    await chooseFree(free);
    await assert.rejects(chooseFree(basic),/paid Outsyd Pro plan is already active/);
    assert.equal(await badge(free),null);
    const workspacePlan = async (did,domain='test')=>(await sql.query('select outsyd_promoter_plan($1,$2) as plan',[did,domain])).rows[0].plan;
    assert.equal(await workspacePlan(basic),'basic');
    assert.equal(await workspacePlan(free),'free');
    assert.equal(await workspacePlan(free,'live'),null);
    await sql.exec('reset role');
    await sql.query(`insert into pro_premium_access_grants (privy_did,domain,expires_at,reason)
      values ($1,'test',now()+interval '30 days','Complimentary access for test')`,[free]);
    await sql.exec('set role service_role');
    assert.equal(await workspacePlan(free),'premium');
    assert.equal(await badge(free),'waived_premium');
    assert.equal(await workspacePlan(free,'live'),null);
    assert.equal((await sql.query('select count(*)::int as count from pro_memberships where privy_did=$1',[free])).rows[0].count,0);
    assert.equal((await sql.query('select count(*)::int as count from promoter_identity_cases where privy_did=$1',[free])).rows[0].count,0);
    await sql.exec('reset role');
    await sql.query("update pro_premium_access_grants set plan='basic',skip_identity_verification=false where privy_did=$1",[free]);
    await sql.exec('set role service_role');
    assert.equal(await workspacePlan(free),'basic');
    assert.equal(await badge(free),'early_access_basic');
    await sql.exec('reset role');
    await sql.query('update pro_premium_access_grants set skip_identity_verification=true where privy_did=$1',[free]);
    await sql.exec('set role service_role');
    assert.equal(await badge(free),'waived_basic');
    await register(free,'free_user','live');
    assert.equal(await badge(free,'live'),null);
    await sql.exec('reset role');
    await sql.query(`insert into pro_premium_access_grants (privy_did,domain,plan,expires_at,reason,skip_identity_verification)
      values ($1,'live','premium',now()+interval '30 days','Complimentary access for live',true)`,[free]);
    await sql.exec('set role service_role');
    assert.equal(await badge(free,'live'),'waived_premium');
    assert.equal(await badge(free),'waived_basic');
    await sql.exec('reset role');
    await sql.query("update pro_premium_access_grants set revoked_at=now() where privy_did=$1 and domain='test'",[free]);
    await sql.exec('set role service_role');
    assert.equal(await workspacePlan(free),'free');
    assert.equal(await badge(free,'live'),'waived_premium');
    const disclosureFor = (did,version='pro-early-access-2026-12')=>sql.query(
      'select accepted from pro_disclosure_acknowledgements where privy_did=$1 and disclosure_version=$2',[did,version]);
    const restoreDisclosure = `insert into pro_disclosure_acknowledgements (privy_did,disclosure_version,accepted)
      values ($1,'pro-early-access-2026-12',true) on conflict (privy_did,disclosure_version) do nothing`;
    assert.deepEqual((await disclosureFor(free)).rows,[]);
    await sql.query(restoreDisclosure,[free]);
    assert.deepEqual((await disclosureFor(free)).rows,[{accepted:true}]);
    assert.deepEqual((await disclosureFor(basic)).rows,[]);
    assert.deepEqual((await disclosureFor(free,'next-version')).rows,[]);
    await sql.query(`insert into pro_disclosure_acknowledgements (privy_did,disclosure_version,accepted)
      values ($1,'pro-early-access-2026-12',false)
      on conflict (privy_did,disclosure_version) do update set accepted=excluded.accepted`,[free]);
    await sql.query(restoreDisclosure,[free]);
    assert.deepEqual((await disclosureFor(free)).rows,[{accepted:false}]);
    const draft = {...eventDetails,slug:'free-draft',published:false};
    const freeEvent = (await save(free,draft,null,'[]')).rows[0].id;
    await save(free,{...draft,title:'Updated draft'},freeEvent,'[]');
    assert.deepEqual((await sql.query('select published,title from events where id=$1',[freeEvent])).rows,[{published:false,title:'Updated draft'}]);
    const freeTickets = (price_kobo,eth_wei=null)=>JSON.stringify([{name:'Regular',price_kobo,capacity:5,eth_wei,active:true}]);
    await assert.rejects(save(free,{...draft,published:true},freeEvent,'[]'),/active ticket tier/);
    await assert.rejects(save(free,{...draft,published:true},freeEvent,freeTickets(200001)),/2,000 per ticket/);
    await assert.rejects(save(free,{...draft,published:true},freeEvent,freeTickets(10000,'12345')),/must be in naira/);
    await save(free,{...draft,published:true},freeEvent,freeTickets(200000));
    await save(free,{...draft,published:true,title:'Updated published event'},freeEvent,freeTickets(200000));
    assert.deepEqual((await sql.query('select published,promoter_free_listing,title from events where id=$1',[freeEvent])).rows,
      [{published:true,promoter_free_listing:true,title:'Updated published event'}]);
    assert.deepEqual((await sql.query('select price_kobo from ticket_types where event_id=$1',[freeEvent])).rows,[{price_kobo:200000}]);
    await assert.rejects(sql.query('update events set rating=5 where id=$1',[freeEvent]),/free_promoter_events_without_rating/);
    assert.equal((await sql.query('select badge from outsyd_public_promoter_events_v2(array[$1]::uuid[])',[freeEvent])).rows[0].badge,null);
    assert.equal((await sql.query("select * from outsyd_promoter_metrics($1,'test')",[free])).rows.length,0);
    await assert.rejects(save(free,{...eventDetails,max_tickets_per_user:2}),/requires Basic or Premium/);
    await assert.rejects(save(basic,{...eventDetails,max_tickets_per_user:2,max_tickets_per_transaction:2}),/requires Premium|require Premium/);
    await assert.rejects(save(basic,{...eventDetails,ticket_transfers_allowed:false}),/require Premium/);
    await assert.rejects(save(basic,{...eventDetails,promoter_featured:true}),/requires Premium/);
    const basicDetails = {...eventDetails,slug:'basic-event',max_tickets_per_user:2};
    const basicEvent = (await save(basic,basicDetails)).rows[0].id;
    const rate = (event,did,stars)=>sql.query('select * from outsyd_rate_event($1,$2,true,$3)',[event,did,stars]);
    const ratingStatus = (did,testMode=true)=>sql.query('select * from outsyd_event_member_rating_status($1,$2,$3)',[basicEvent,did,testMode]);
    const ratingSummary = ()=>sql.query('select average,votes from outsyd_event_rating_summary(array[$1]::uuid[])',[basicEvent]);
    assert.deepEqual((await ratingStatus(staff)).rows,[]);
    await assert.rejects(rate(basicEvent,staff,4),/Ratings are unavailable/);
    await save(basic,{...basicDetails,ratings_enabled:true},basicEvent);
    const {rows:[ratingTier]} = await sql.query('select id from ticket_types where event_id=$1',[basicEvent]);
    const reserveRatingTicket = async (did,tier=ratingTier.id,quantity=1)=>{
      const id = randomUUID();
      await sql.query("select outsyd_reserve_event_checkout($1,$2,$3,$4,'card',84532,null,$5,null)",
        [id,tier,did,'0x'+'1'.repeat(40),quantity]);
      return id;
    };
    const settleRatingTicket = (id,token)=>sql.query('select settle_outsyd_order($1,$2,now(),$3,$4)',
      [id,'paystack:rating-'+token,'0x'+'2'.repeat(40),token]);
    await assert.rejects(reserveRatingTicket(staff,ratingTier.id,2),/checkout option/);
    const staffRatingOrder = await reserveRatingTicket(staff);
    assert.deepEqual((await ratingStatus(staff)).rows,[{can_rate:false,own_rating:null}]);
    await assert.rejects(rate(basicEvent,staff,4),/Only confirmed ticket holders/);
    await settleRatingTicket(staffRatingOrder,'66501');
    await settleRatingTicket(await reserveRatingTicket(free),'66502');
    assert.deepEqual((await ratingStatus(staff,false)).rows,[]);
    assert.deepEqual((await ratingStatus(staff)).rows,[{can_rate:true,own_rating:null}]);
    await sql.query('insert into event_member_ratings(event_id,privy_did,stars) values($1,$2,5)',[basicEvent,premium]);
    assert.deepEqual((await rate(basicEvent,staff,4)).rows,[{average:'4.0',votes:1}]);
    assert.deepEqual((await rate(basicEvent,free,2)).rows,[{average:'3.0',votes:2}]);
    assert.deepEqual((await rate(basicEvent,staff,5)).rows,[{average:'3.5',votes:2}]);
    assert.deepEqual((await ratingStatus(staff)).rows,[{can_rate:true,own_rating:5}]);
    assert.deepEqual((await ratingStatus(premium)).rows,[{can_rate:false,own_rating:null}]);
    await assert.rejects(rate(basicEvent,basic,5),/cannot rate their own event/);
    await assert.rejects(rate(freeEvent,staff,5),/Ratings are unavailable/);
    await assert.rejects(save(free,{...draft,published:true,ratings_enabled:true},freeEvent,freeTickets(200000)),/requires Basic or Premium/);
    await save(basic,{...basicDetails,ratings_enabled:false},basicEvent);
    await assert.rejects(rate(basicEvent,staff,5),/Ratings are unavailable/);
    assert.deepEqual((await ratingSummary()).rows,[]);
    await save(basic,{...basicDetails,ratings_enabled:true},basicEvent);
    assert.deepEqual((await ratingSummary()).rows,[{average:'3.5',votes:2}]);
    const basicTiers = JSON.parse(tickets);
    await save(basic,{...basicDetails,ratings_enabled:true},basicEvent,JSON.stringify([...basicTiers,{...basicTiers[0],name:'VIP'}]));
    const {rows:[basicVip]} = await sql.query("select id from ticket_types where event_id=$1 and name='VIP'",[basicEvent]);
    await settleRatingTicket(await reserveRatingTicket(staff,basicVip.id),'66503');
    await assert.rejects(reserveRatingTicket(staff),/account has reached this event’s ticket limit/);
    const {rows:[profileEdit]} = await sql.query("select outsyd_save_promoter_profile($1,'test','ignored_handle',$2) as slug",[basic,{
      name:'New promoter name',city:'Abuja',description:'Independent cultural events.',category:'Collective',
      website:'https://example.com',contact:'private@example.com',social:'',evidence:'https://example.com/private',
    }]);
    assert.equal(profileEdit.slug,'basic');
    const {rows:[publicPromoter]} = await sql.query('select * from outsyd_public_promoter_events_v3(array[$1]::uuid[])',[basicEvent]);
    assert.equal(publicPromoter.name,'New promoter name');
    assert.equal(publicPromoter.slug,'basic');
    assert.ok(!('contact' in publicPromoter) && !('evidence' in publicPromoter));
    const {rows:[editedRegistration]} = await sql.query("select organizer_status,organizer_details from promoter_registrations where privy_did=$1 and domain='test'",[basic]);
    assert.equal(editedRegistration.organizer_status,'approved');
    assert.equal(editedRegistration.organizer_details.contact,'private@example.com');
    const regular = JSON.parse(tickets)[0];
    const vip = {...regular,name:'VIP',price_kobo:20000};
    const vvip = {...regular,name:'VVIP',price_kobo:30000};
    const basicDraft = {...eventDetails,slug:'basic-draft-tiers',published:false};
    const basicDraftId = (await save(basic,basicDraft,null,JSON.stringify([regular,vip,vvip]))).rows[0].id;
    const draftTiers = async ()=>(await sql.query('select name,active from ticket_types where event_id=$1 order by name',[basicDraftId])).rows;
    await save(basic,basicDraft,basicDraftId,JSON.stringify([regular,{...vvip,active:false}]));
    assert.deepEqual(await draftTiers(),[{name:'Regular',active:true},{name:'VVIP',active:false}]);
    await save(basic,{...basicDraft,published:true},basicDraftId);
    assert.deepEqual(await draftTiers(),[{name:'Regular',active:true}]);
    const custom = {...regular,name:'Backstage Pass'};
    await assert.rejects(save(basic,{...eventDetails,slug:'basic-custom'},null,JSON.stringify([regular,custom])),/custom ticket tiers requires Premium/);
    await reserve(premiumCheckout,premium,'premium',1000000);
    assert.equal((await pay(premiumCheckout,'outsyd-pro-'+premiumCheckout,1000000,31,'SUB_test')).rows[0].paid,true);
    assert.equal(await entitlement(premium),'premium');
    assert.equal(await badge(premium),'early_access_premium');
    const {rows:[undisclosedEvent]} = await save(premium,{...eventDetails,slug:'undisclosed-venue-test',venue:'Undisclosed'});
    const setTicketVenue = (did,domain,event,venue)=>sql.query('select outsyd_set_ticket_venue($1,$2,$3,$4)',[did,domain,event,venue]);
    const privateVenue = 'Suite 3, 56 Example Road';
    await assert.rejects(setTicketVenue(basic,'test',undisclosedEvent.id,privateVenue),/requires Outsyd Pro Premium/);
    await assert.rejects(setTicketVenue(premium,'live',undisclosedEvent.id,privateVenue),/requires Outsyd Pro Premium/);
    await assert.rejects(setTicketVenue(premium,'test',basicEvent,privateVenue),/Event not found/);
    await setTicketVenue(premium,'test',undisclosedEvent.id,privateVenue);
    assert.equal((await sql.query('select venue from events where id=$1',[undisclosedEvent.id])).rows[0].venue,'Undisclosed');
    const {rows:[undisclosedTier]} = await sql.query('select id from ticket_types where event_id=$1',[undisclosedEvent.id]);
    const privateOrder = await reserveRatingTicket(staff,undisclosedTier.id);
    await settleRatingTicket(privateOrder,'66504');
    const {rows:[privateTicket]} = await sql.query('select id from tickets where order_id=$1',[privateOrder]);
    const artwork = 'https://example.com/collectible.webp';
    const saveCollectible = (owner,test,event,quantity,image)=>sql.query(
      "select outsyd_save_collectible_campaign($1,$2,$3,'Outsyd collectible', $4, $5) as id",[owner,test,event,quantity,image]);
    await assert.rejects(saveCollectible(basic,true,basicEvent,1,artwork),/requires Outsyd Pro Premium/);
    await assert.rejects(saveCollectible(premium,false,undisclosedEvent.id,1,artwork),/requires Outsyd Pro Premium|in your workspace/);
    await assert.rejects(saveCollectible(free,true,undisclosedEvent.id,1,artwork),/requires Outsyd Pro Premium/);
    await assert.rejects(saveCollectible(premium,true,basicEvent,1,artwork),/in your workspace/);
    await assert.rejects(saveCollectible(premium,true,undisclosedEvent.id,1,null),/Add an image/);
    const {rows:[collectible]} = await saveCollectible(premium,true,undisclosedEvent.id,1,artwork);
    assert.equal((await saveCollectible(premium,true,undisclosedEvent.id,1,null)).rows[0].id,collectible.id);
    assert.deepEqual((await sql.query('select o.privy_did,o.status,c.image_url from collectible_offers o join collectible_campaigns c on c.id=o.campaign_id where c.id=$1',[collectible.id])).rows,
      [{privy_did:staff,status:'pending',image_url:artwork}]);
    const ticketVenue = async (did)=>(await sql.query('select venue from outsyd_member_ticket_venues($1,$2,$3)',[did,[privateTicket.id],[]])).rows;
    assert.deepEqual(await ticketVenue(free),[]);
    assert.deepEqual(await ticketVenue(staff),[{venue:privateVenue}]);
    await sql.query('update tickets set owner_did=$1 where id=$2',[free,privateTicket.id]);
    assert.deepEqual(await ticketVenue(staff),[]);
    assert.deepEqual(await ticketVenue(free),[{venue:privateVenue}]);
    await setTicketVenue(premium,'test',undisclosedEvent.id,null);
    assert.deepEqual(await ticketVenue(free),[]);
    const simulated = {status:'verified',nin_verified:true,profile_matched:true,face_matched:true,liveness_verified:true};
    const syntheticReference = randomUUID();
    const simulate = did=>sql.query('select outsyd_apply_identity_simulation($1,$2,$3) as status',[did,syntheticReference,simulated]);
    assert.equal((await simulate(premium)).rows[0].status,'verified');
    assert.equal((await simulate(premium)).rows[0].status,'verified');
    await assert.rejects(simulate(basic),/could not be found/);
    assert.equal(await badge(premium),'early_access_premium');
    await assert.rejects(save(premium,eventDetails,basicEvent),/Event not found/);
    const additional = {...regular,name:'Meet & Greet'};
    const premiumDraft = {...eventDetails,slug:'custom-draft',published:false};
    await assert.rejects(save(premium,premiumDraft,null,JSON.stringify([custom,{...custom,name:'BACKSTAGE PASS'}])),/different name/);
    const premiumDraftId = (await save(premium,premiumDraft,null,JSON.stringify([regular,custom,additional]))).rows[0].id;
    const savedCustom = async ()=>(await sql.query('select id,price_kobo from ticket_types where event_id=$1 and name=$2',[premiumDraftId,custom.name])).rows[0];
    const initialCustom = await savedCustom();
    await save(premium,premiumDraft,premiumDraftId,JSON.stringify([regular,{...custom,price_kobo:17500}]));
    assert.deepEqual(await savedCustom(),{id:initialCustom.id,price_kobo:17500});
    assert.equal((await sql.query('select id from ticket_types where event_id=$1 and name=$2',[premiumDraftId,additional.name])).rows.length,0);
    const regularState = async ()=>(await sql.query("select id,active,removed_at is not null as removed from ticket_types where event_id=$1 and name='Regular'",[premiumDraftId])).rows[0];
    const originalRegular = await regularState();
    await save(premium,{...premiumDraft,published:true},premiumDraftId,JSON.stringify([custom]));
    assert.deepEqual(await regularState(),{...originalRegular,active:false,removed:true});
    assert.deepEqual((await sql.query('select name from ticket_types where event_id=$1 and active',[premiumDraftId])).rows,[{name:custom.name}]);
    await save(premium,premiumDraft,premiumDraftId,JSON.stringify([regular,custom]));
    assert.deepEqual(await regularState(),originalRegular);
    await assert.rejects(save(basic,basicDraft,basicDraftId,JSON.stringify([vvip])),/Removing the Regular ticket tier requires Premium/);
    const receipt = randomUUID();
    const markView = did=>sql.query('insert into ticket_receipt_views(privy_did,receipt_id) values ($1,$2) on conflict do nothing',[did,receipt]);
    await markView(staff);
    await markView(staff);
    assert.equal((await sql.query('select receipt_id from ticket_receipt_views where privy_did=$1',[staff])).rows.length,1);
    assert.equal((await sql.query('select receipt_id from ticket_receipt_views where privy_did=$1',[basic])).rows.length,0);
    assert.equal((await sql.query("select has_table_privilege('authenticated','public.ticket_receipt_views','select') as allowed")).rows[0].allowed,false);
    const premiumTiers = JSON.stringify([regular,vip,vvip,custom,additional]);
    const premiumDetails = {...eventDetails,max_tickets_per_user:4,max_tickets_per_transaction:2,
      ticket_transfers_allowed:false,promoter_featured:true,ratings_enabled:true};
    await assert.rejects(save(premium,{...premiumDetails,max_tickets_per_transaction:5},null,premiumTiers),/at or below the limit per customer/);
    const premiumEvent = (await save(premium,premiumDetails,null,premiumTiers)).rows[0].id;
    const countdown = async id=>(await sql.query('select countdown_enabled from events where id=$1',[id])).rows[0].countdown_enabled;
    assert.equal(await countdown(premiumEvent),false);
    await assert.rejects(save(basic,{...eventDetails,countdown_enabled:true},basicEvent),/countdowns require Premium/);
    await assert.rejects(save(free,{...eventDetails,countdown_enabled:true},freeEvent),/countdowns require Premium/);
    await save(premium,{...premiumDetails,countdown_enabled:true},premiumEvent,premiumTiers);
    assert.equal(await countdown(premiumEvent),true);
    assert.equal(await countdown(basicEvent),false);
    await save(premium,premiumDetails,premiumEvent,premiumTiers);
    assert.equal(await countdown(premiumEvent),true);
    await save(premium,{...premiumDetails,countdown_enabled:false},premiumEvent,premiumTiers);
    assert.equal(await countdown(premiumEvent),false);
    assert.deepEqual((await sql.query('select ratings_enabled from events where id=$1',[premiumEvent])).rows,[{ratings_enabled:true}]);
    const {rows:[offer]} = await sql.query('select id from ticket_types where event_id=$1 and name=$2',[premiumEvent,custom.name]);
    await sql.query("insert into promoter_discounts(event_id,code,percent,max_uses) values($1,'GUEST20',20,1)",[premiumEvent]);
    const order = randomUUID();
    const wallet = '0x'+'1'.repeat(40);
    const placeOrder = (id,tier,quantity,did=staff)=>sql.query(
      "select (outsyd_reserve_event_checkout($1,$2,$3,$4,'card',84532,null,$5,null)).id",[id,tier,did,wallet,quantity]);
    await assert.rejects(placeOrder(randomUUID(),offer.id,3),/up to 2 ticket\(s\) per transaction/);
    const book = (id,did)=>sql.query(`select (outsyd_reserve_event_checkout($1,$2,$3,$4,'card',84532,null,2,'GUEST20')).price_kobo as amount`,[id,offer.id,did,wallet]);
    assert.equal((await book(order,staff)).rows[0].amount,16000);
    assert.equal((await book(order,staff)).rows[0].amount,16000);
    await assert.rejects(book(randomUUID(),basic),/code is unavailable/);
    await sql.query('select settle_outsyd_order($1,$2,now(),$3,$4)',[order,'paystack:pro-event','0x'+'2'.repeat(40),'123']);
    const {rows:groupTickets} = await sql.query('select id,token_id from tickets where order_id=$1 order by id',[order]);
    assert.equal(groupTickets.length,2);
    const [issued,unused] = groupTickets;
    assert.notEqual(issued.id,unused.id);
    assert.notEqual(issued.token_id,unused.token_id);
    const {rows:[premiumVip]} = await sql.query("select id from ticket_types where event_id=$1 and name='VIP'",[premiumEvent]);
    const separateOrder = randomUUID();
    await placeOrder(separateOrder,premiumVip.id,1);
    await assert.rejects(placeOrder(randomUUID(),premiumVip.id,2),/account has reached this event’s ticket limit/);
    await sql.query('select settle_outsyd_order($1,$2,now(),$3,$4)',[separateOrder,'paystack:separate-pro-event','0x'+'2'.repeat(40),'124']);
    const {rows:[separate]} = await sql.query('select id,token_id from tickets where order_id=$1',[separateOrder]);
    assert.equal(new Set([issued.id,unused.id,separate.id]).size,3);
    assert.equal(new Set([issued.token_id,unused.token_id,separate.token_id]).size,3);
    await assert.rejects(save(premium,premiumDetails,premiumEvent,JSON.stringify([regular,vip,vvip,{...custom,capacity:1},additional])),
      /Capacity cannot be lower than tickets already sold or reserved/);
    assert.equal((await sql.query('select chain_id from tickets where id=$1',[issued.id])).rows[0].chain_id,84532);
    await sql.query('update tickets set minted_at=now(),mint_hash=$2 where order_id=$1 or order_id=$3',[order,'0x'+'a'.repeat(64),separateOrder]);
    const checkin = (did,event)=>sql.query('select outsyd_check_in_ticket($1,$2,$3,$4,null)',[did,event,issued.id,wallet]);
    await assert.rejects(checkin(free,freeEvent),/unavailable for this account/);
    await assert.rejects(checkin(basic,premiumEvent),/unavailable for this account/);
    await assert.rejects(checkin(premium,basicEvent),/unavailable for this account/);
    await sql.query('insert into profiles(privy_did,details) values($1,$2)',[staff,{
      fullName:'Test Staff',username:'test_staff',phone:'+2348000000004',address:'123 Example Street',city:'Lagos',dateOfBirth:'1994-06-12',gender:'nonbinary',
    }]);
    await sql.query('insert into promoter_team(event_id,member_did) values($1,$2)',[premiumEvent,staff]);
    const createLink = event=>sql.query('insert into promoter_activation_links(event_id) values($1) on conflict(event_id) do nothing returning id',[event]);
    const {rows:[scanner]} = await createLink(premiumEvent);
    const {rows:[basicScanner]} = await createLink(basicEvent);
    const {rows:[freeScanner]} = await createLink(freeEvent);
    assert.deepEqual((await createLink(premiumEvent)).rows,[]);
    assert.deepEqual((await sql.query('select id from promoter_activation_links where event_id=$1',[premiumEvent])).rows,[scanner]);
    const scannerEvent = async (actor,link=scanner.id,domain='test')=>(await sql.query(
      'select * from outsyd_scan_link_event($1,$2,$3)',[actor,link,domain])).rows;
    assert.deepEqual(await scannerEvent(premium),[{id:premiumEvent,title:eventDetails.title}]);
    assert.deepEqual(await scannerEvent(staff),await scannerEvent(premium));
    assert.equal((await scannerEvent(basic,basicScanner.id))[0].id,basicEvent);
    assert.deepEqual(await scannerEvent(basic),[]);
    assert.deepEqual(await scannerEvent(staff,basicScanner.id),[]);
    assert.deepEqual(await scannerEvent(free,freeScanner.id),[]);
    assert.deepEqual(await scannerEvent(premium,scanner.id,'live'),[]);
    assert.deepEqual(await scannerEvent(premium,randomUUID()),[]);
    const {rows:[scannerGrants]} = await sql.query(`select
      has_table_privilege('anon','promoter_activation_links','select') as anon_links,
      has_function_privilege('authenticated','outsyd_scan_link_event(text,uuid,text)','execute') as user_scanner`);
    assert.deepEqual(scannerGrants,{anon_links:false,user_scanner:false});
    const activate = (actor,ticket,expiry,walletAddress=wallet,transferId=null)=>sql.query(
      'select * from outsyd_activate_ticket($1,$2,$3,$4,$5,$6)',[actor,premiumEvent,ticket,walletAddress,transferId,expiry]);
    const freshCode = new Date(Date.now()+120000).toISOString();
    const expiredCode = new Date(Date.now()-120000).toISOString();
    await assert.rejects(activate(staff,unused.id,expiredCode),/code has expired/);
    const {rows:[first]} = await activate(staff,issued.id,freshCode);
    assert.equal(first.already_activated,false);
    assert.equal(first.ticket_tier,custom.name);
    const {rows:[duplicate]} = await activate(premium,issued.id,expiredCode);
    assert.equal(duplicate.already_activated,true);
    assert.deepEqual(duplicate.activated_at,first.activated_at);
    await assert.rejects(checkin(premium,premiumEvent),/already checked in/);
    const receiver = '0x'+'9'.repeat(40);
    const send = ticket=>sql.query('select queue_outsyd_transfer($1,$2,$3,null,$4,null) as job',[ticket,staff,wallet,receiver]);
    await assert.rejects(send(issued.id),/activated ticket cannot be transferred/);
    await assert.rejects(send(unused.id),/transfers are disabled/);
    await save(premium,{...premiumDetails,ticket_transfers_allowed:true},premiumEvent,premiumTiers);
    const {rows:[queued]} = await send(unused.id);
    await save(premium,premiumDetails,premiumEvent,premiumTiers);
    assert.deepEqual((await send(unused.id)).rows,[queued]);
    await assert.rejects(send(separate.id),/transfers are disabled/);
    await assert.rejects(activate(staff,unused.id,freshCode),/transfer in progress/);
    const transferLease = randomUUID();
    await sql.query('select claim_outsyd_transfer($1,84532,$2,true)',[transferLease,'0x'+'2'.repeat(40)]);
    await sql.query('update ticket_transfers set tx_hash=$1 where id=$2',['0x'+'b'.repeat(64),queued.job]);
    await sql.query('select confirm_outsyd_transfer($1,$2)',[queued.job,transferLease]);
    await assert.rejects(activate(staff,unused.id,freshCode),/not valid for this event/);
    assert.equal((await activate(staff,unused.id,freshCode,receiver,queued.job)).rows[0].already_activated,false);
    assert.equal((await activate(staff,separate.id,freshCode)).rows[0].already_activated,false);
    assert.equal((await activate(staff,separate.id,freshCode)).rows[0].already_activated,true);
    const {rows:activationLog} = await sql.query(`select c.ticket_id,c.scanned_by,t.name from promoter_checkins c
      join tickets n on n.id=c.ticket_id join orders o on o.id=n.order_id join ticket_types t on t.id=o.ticket_type_id
      where c.event_id=$1 order by c.ticket_id`,[premiumEvent]);
    assert.deepEqual(activationLog,[...groupTickets.map(item=>({ticket_id:item.id,scanned_by:staff,name:custom.name})),
      {ticket_id:separate.id,scanned_by:staff,name:'VIP'}].sort((a,b)=>a.ticket_id.localeCompare(b.ticket_id)));
    await sql.query('delete from promoter_team where event_id=$1 and member_did=$2',[premiumEvent,staff]);
    assert.deepEqual(await scannerEvent(staff),[]);
    await assert.rejects(activate(staff,issued.id,freshCode),/unavailable for this account/);
    await pay(premiumCheckout,'renewal-test',1000000,60,'SUB_test');
    await pay(premiumCheckout,'renewal-test',1000000,90,'SUB_test');
    const {rows:[membership]} = await sql.query('select paid_until from pro_memberships where privy_did=$1',[premium]);
    assert.ok(Date.parse(membership.paid_until) < Date.now()+61*86400000);
    assert.equal((await sql.query('select count(*)::int as total from pro_payments')).rows[0].total,3);
    await sql.query("select outsyd_reverse_pro_charge('renewal-test','test')");
    const {rows:[restored]} = await sql.query('select paid_until from pro_memberships where privy_did=$1',[premium]);
    assert.ok(Date.parse(restored.paid_until)<Date.now()+32*86400000);
    await review(premium,'suspended');
    assert.equal(await badge(premium),null);
    assert.equal(await entitlement(premium),'premium');
    assert.equal((await sql.query('select restricted from outsyd_public_promoter_events_v2(array[$1]::uuid[])',[premiumEvent])).rows[0].restricted,true);
    await assert.rejects(book(randomUUID(),basic),/Ticket sales are unavailable/);
    await review(premium,'approved');
    assert.equal(await badge(premium),'early_access_premium');
    assert.ok((await sql.query("select * from outsyd_pro_notices($1,'test')",[premium])).rows.some(row=>row.title==='Outsyd Pro is active'));
    await assert.rejects(sql.query("select outsyd_control_verification_rollout('did:privy:admin','launch',false)"),/Live verification must be ready/);
    const liveId = randomUUID();
    await sql.query("select outsyd_submit_organizer($1,'live','basic','Lagos',$2)",[basic,{name:'Basic',description:'Organizer fixture for rollout tests.'}]);
    await sql.query("select outsyd_reserve_pro_checkout($1,$2,'basic','monthly','PLN_live','live','basic@example.com',500000)",[liveId,basic]);
    await pay(liveId,'outsyd-pro-'+liveId,500000);
    const liveBadge = () => sql.query("select outsyd_promoter_badge($1,'live') as badge",[basic]).then(({rows})=>rows[0].badge);
    assert.equal(await liveBadge(),'early_access_basic');
    await sql.query("select outsyd_control_verification_rollout('did:privy:admin','launch',true)");
    assert.equal(await liveBadge(),'early_access_basic');
    await sql.query("update promoter_verification_deadlines set deadline=now()-interval '1 second' where privy_did=$1",[basic]);
    assert.equal(await liveBadge(),null);
    assert.equal(await entitlement(basic,'live'),'basic');
    await sql.query("select outsyd_extend_verification_deadline('did:privy:admin',$1,7,'Provider delay')",[basic]);
    assert.equal(await liveBadge(),'early_access_basic');
    await sql.query("select outsyd_control_verification_rollout('did:privy:admin','pause',false)");
    await sql.query("select outsyd_control_verification_rollout('did:privy:admin','resume',true)");
    await sql.query("update pro_memberships set paid_until=now()-interval '1 second' where privy_did=$1",[premium]);
    assert.equal(await entitlement(premium),null);
    await assert.rejects(checkin(staff,premiumEvent),/unavailable for this account/);
    await sql.exec('reset role; set role anon;');
    await assert.rejects(sql.query('select * from pro_memberships'),/permission denied/);
    await assert.rejects(sql.query('select * from pro_disclosure_acknowledgements'),/permission denied/);
    await assert.rejects(sql.query('select * from promoter_registrations'),/permission denied/);
    await assert.rejects(sql.query('select * from event_ticket_venues'),/permission denied/);
    await assert.rejects(ticketVenue(free),/permission denied/);
    await assert.rejects(workspacePlan(free),/permission denied/);
    await assert.rejects(entitlement(premium),/permission denied/);
  } finally {
    await sql.close();
  }
});

test('the ticket NFT contract compiles and exposes ERC-721 ownership and metadata', () => {
  const contract = compileTicket();
  const names = contract.abi.map((item) => item.name);
  assert.ok(contract.evm.bytecode.object.length > 0);
  for (const name of ['mint', 'ownerOf', 'tokenURI', 'locked', 'MINTER_ROLE', 'transferFrom', 'transferTicket']) assert.ok(names.includes(name), name);
});

test('the ticketing migration preserves the original draft and creates unpublished event copies', async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.users(id uuid primary key);
      create table public.events(
        id bigint generated by default as identity primary key, title text, description text,
        location text, category text, price numeric, event_date timestamp, image_url text,
        organizer_id uuid references public.users(id)
      );
      create table public.tickets(id uuid primary key, event_id bigint references public.events(id), ticket_code text);
      create table public.payments(ticket_id uuid references public.tickets(id));
      create table public.wallet(user_id uuid references public.users(id));
      grant select on public.events to anon;
      insert into public.events(title,location,price,event_date)
        values ('Earlier draft','Lagos',50000,'2026-10-20 19:00:00');
    `);
    const migration = readdirSync('supabase/migrations').find((name) => name.endsWith('_outsyd_ticketing.sql'));
    await sql.exec(readFileSync('supabase/migrations/' + migration,'utf8'));
    assert.deepEqual((await sql.query('select id,price from outsyd_draft.events')).rows,[{id:1,price:'50000'}]);
    const {rows:[event]} = await sql.query('select slug,title,city,starts_at,published from public.events');
    assert.equal(event.slug,'draft-event-1');
    assert.equal(event.title,'Earlier draft');
    assert.equal(event.city,'Lagos');
    assert.equal(event.starts_at.toISOString(),'2026-10-20T18:00:00.000Z');
    assert.equal(event.published,false);
    await sql.exec('set role anon');
    await assert.rejects(sql.query('select * from outsyd_draft.events'),/permission denied/);
  } finally {
    await sql.close();
  }
});

test('database enforces availability, stable order IDs, payment idempotency, mint leases, and role access', async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `);
    for (const migration of readdirSync('supabase/migrations').filter((name)=>name.endsWith('.sql')).sort()) {
      if (migration.endsWith('_require_profile_details.sql')) {
        await sql.query('insert into profiles(privy_did,details) values ($1,$2)',[
          'did:privy:legacy-profile',{fullName:'Existing Attendee',phone:'+2348000000001'},
        ]);
      }
      await sql.exec(readFileSync('supabase/migrations/' + migration, 'utf8'));
    }
    const { rows: [{ id: event }] } = await sql.query("insert into events(slug,title,description,starts_at,venue,city,category,image_url,published) values ('sample','Sample','An event',now()+interval '7 days','Venue','Lagos','Music','/media/hero.jpg',true) returning id");
    const { rows: [{ id: tier }] } = await sql.query("insert into ticket_types(event_id,name,price_kobo,capacity) values ($1,'Regular',5000,1) returning id",[event]);
    const address = '0x' + '1'.repeat(40);
    const contract = '0x' + '2'.repeat(40);
    const reserve = (id, did = 'did:privy:test') => sql.query("select (reserve_outsyd_order($1,$2,$3,$4,'card',11155111,null)).id",[id,tier,did,address]);
    const settle = (id, ref, token) => sql.query("select settle_outsyd_order($1,$2,now(),$3,$4) as status",[id,ref,contract,token]);
    const expired = randomUUID();
    const id = randomUUID();

    await sql.exec('set role service_role');
    const {rows:[preview]} = await sql.query(`insert into events
      (slug,title,description,starts_at,venue,city,category,image_url,published,is_test,preview_only)
      values ('sample-preview','Preview','A preview event',now()+interval '7 days','Venue','Lagos','Music','/media/hero.jpg',true,false,true)
      returning id`);
    const {rows:[previewTier]} = await sql.query(`insert into ticket_types (event_id,name,price_kobo,eth_wei,capacity)
      values ($1,'Regular',12000,'100000000000000',10) returning id`,[preview.id]);
    for (const method of ['card','bank_transfer','eth']) {
      await assert.rejects(sql.query('select outsyd_reserve_event_checkout($1,$2,$3,$4,$5,8453,$6,1,null)',[
        randomUUID(),previewTier.id,'did:privy:test',address,method,method==='eth' ? contract : null,
      ]),/Tickets are unavailable for preview events/);
    }
    assert.equal((await sql.query('select count(*)::int as total from orders where ticket_type_id=$1',[previewTier.id])).rows[0].total,0);
    assert.ok((await sql.query('select published_at from events where id=$1',[event])).rows[0].published_at);
    await sql.query("insert into collectible_campaigns(event_id,promoter_did,title,quantity) values ($1,'did:privy:promoter','Outsyd Tee',1),($1,'did:privy:promoter','Outsyd Cap',1)",[event]);
    await assert.rejects(sql.query("select reserve_outsyd_order($1,$2,'did:privy:test',$3,'bank_transfer',11155111,null)",[randomUUID(),tier,address]),/at least ₦100/);
    const profileDid = 'did:privy:profile-test';
    const completeProfile = {
      fullName:'Test Attendee',username:'test_attendee',phone:'+2348000000000',address:'123 Example Street',city:'Lagos',
      dateOfBirth:'1994-06-12',gender:'nonbinary',
    };
    const insertProfile = (did,details)=>sql.query('insert into profiles(privy_did,details) values ($1,$2)',[did,details]);
    assert.equal((await sql.query("select count(*)::int as total from profiles where privy_did='did:privy:legacy-profile'")).rows[0].total,1);
    for (const incomplete of [
      {fullName:completeProfile.fullName,phone:completeProfile.phone},
      {...completeProfile,address:'   '},
      {...completeProfile,city:''},
      {...completeProfile,dateOfBirth:'1994-02-31'},
      {...completeProfile,gender:'prefer-not-to-say'},
    ]) await assert.rejects(insertProfile(profileDid,incomplete),/profiles_required_personal_details/);
    await assert.rejects(insertProfile(profileDid,{...completeProfile,username:''}),/profiles_username_required/);
    await insertProfile(profileDid,completeProfile);
    await assert.rejects(insertProfile('did:privy:duplicate',{...completeProfile,phone:'+2348000000003'}),/profiles_username_unique/);
    assert.equal((await sql.query("select details->>'phone' as number from profiles where privy_did=$1",[profileDid])).rows[0].number,'+2348000000000');
    await reserve(expired);
    await assert.rejects(reserve(id), /sold out/);
    await sql.query("update orders set created_at = now()-interval '1 hour', expires_at = now()-interval '30 minutes' where id = $1",[expired]);
    assert.equal((await reserve(id)).rows[0].id,id);
    assert.equal((await reserve(id)).rows[0].id,id);
    await assert.rejects(reserve(id,'did:privy:different'), /already in use/);
    assert.equal((await settle(expired,'paystack:late','1')).rows[0].status,'payment_review');
    assert.equal((await settle(id,'paystack:confirmed','2')).rows[0].status,'paid');
    assert.equal((await settle(id,'paystack:confirmed','2')).rows[0].status,'paid');
    assert.equal((await sql.query('select order_id from tickets')).rows[0].order_id,id);
    await assert.rejects(reserve(randomUUID()), /sold out/);

    const lease = randomUUID();
    const claimMint = (chain,issuer,test=false)=>sql.query('select order_id from claim_outsyd_ticket($1,$2,$3,$4)',[lease,chain,issuer,test]);
    assert.equal((await claimMint(84532,contract)).rows.length,0);
    assert.equal((await claimMint(11155111,address)).rows.length,0);
    assert.equal((await claimMint(11155111,contract,true)).rows.length,0);
    assert.equal((await claimMint(11155111,contract)).rows[0].order_id,id);
    assert.equal((await sql.query('select order_id from claim_outsyd_ticket($1)',[randomUUID()])).rows.length,0);

    const {rows:offers} = await sql.query('select id,status,shipping_address from collectible_offers where order_id=$1 order by item_name',[id]);
    assert.equal(offers.length,2);
    assert.ok(offers.every((offer)=>offer.status === 'pending' && offer.shipping_address === null));
    const respond = (offer,did,status)=>sql.query('select outsyd_respond_collectible($1,$2,$3) as status',[offer.id,did,status]);
    assert.equal((await respond(offers[0],profileDid,'accepted')).rows[0].status,null);
    await assert.rejects(respond(offers[0],'did:privy:test','accepted'),/delivery address/);
    await insertProfile('did:privy:test',{...completeProfile,fullName:'Test Buyer',username:'test_buyer',phone:'+2348000000002'});
    assert.equal((await respond(offers[0],'did:privy:test','accepted')).rows[0].status,'accepted');
    assert.equal((await respond(offers[0],'did:privy:test','rejected')).rows[0].status,'accepted');
    assert.equal((await respond(offers[1],'did:privy:test','rejected')).rows[0].status,'rejected');
    assert.deepEqual((await sql.query('select status,shipping_name,shipping_address from collectible_offers order by item_name')).rows,[
      {status:'accepted',shipping_name:'Test Buyer',shipping_address:'123 Example Street'},
      {status:'rejected',shipping_name:null,shipping_address:null},
    ]);
    await sql.query('update ticket_types set capacity=2 where id=$1',[tier]);
    const later = randomUUID();
    await reserve(later,profileDid);
    assert.equal((await settle(later,'paystack:later','3')).rows[0].status,'paid');
    assert.equal((await sql.query('select id from collectible_offers where order_id=$1',[later])).rows.length,0);
    assert.equal((await sql.query('select count(*)::int as total from tickets')).rows[0].total,2);

    await sql.query('update ticket_types set capacity=10 where id=$1',[tier]);
    const secondTier = (await sql.query("insert into ticket_types(event_id,name,price_kobo,capacity) values ($1,'VIP',8000,6) returning id",[event])).rows[0].id;
    const bulkBuyer = 'did:privy:bulk-buyer';
    const multi = randomUUID();
    const reserveQuantity = (orderId,type,qty)=>sql.query("select (reserve_outsyd_order($1,$2,$3,$4,'card',11155111,null,$5)).price_kobo as price",[orderId,type,bulkBuyer,address,qty]);
    await assert.rejects(reserveQuantity(multi,tier,2),/up to 1 ticket/);
    await sql.query('update events set max_tickets_per_user=3 where id=$1',[event]);
    assert.equal((await reserveQuantity(multi,tier,2)).rows[0].price,10000);
    await assert.rejects(reserveQuantity(multi,tier,1),/already in use/);
    await assert.rejects(reserveQuantity(randomUUID(),secondTier,2),/reached this event/);
    assert.equal((await sql.query('select count(*)::int as total from tickets where order_id=$1',[multi])).rows[0].total,0);
    assert.equal((await settle(multi,'paystack:multi','4')).rows[0].status,'paid');
    const tickets = (await sql.query('select id,token_id from tickets where order_id=$1 order by token_id',[multi])).rows;
    assert.equal(tickets.length,2);
    assert.equal(new Set(tickets.map(({token_id})=>token_id)).size,2);
    await sql.query("update tickets set mint_hash=$1,minted_at=now(),lease_token=null,lease_until=null",['0x'+'1'.repeat(64)]);
    const recipient = '0x'+'3'.repeat(40);
    const transfer = (did,from,to)=>sql.query('select queue_outsyd_transfer($1,$2,$3,$4,$5,$6) as id',[multi,did,from,profileDid,to,'Enjoy the event']);
    await assert.rejects(transfer('did:privy:wrong',address,recipient),/no longer own/);
    const queued = (await transfer(bulkBuyer,address,recipient)).rows[0].id;
    assert.equal((await transfer(bulkBuyer,address,recipient)).rows[0].id,queued);
    await assert.rejects(transfer(bulkBuyer,address,'0x'+'4'.repeat(40)),/transfer in progress/);
    const claimTransfer = (chain,issuer,test=false)=>sql.query('select id from claim_outsyd_transfer($1,$2,$3,$4)',[lease,chain,issuer,test]);
    assert.equal((await claimTransfer(84532,contract)).rows.length,0);
    assert.equal((await claimTransfer(11155111,address)).rows.length,0);
    assert.equal((await claimTransfer(11155111,contract,true)).rows.length,0);
    assert.equal((await claimTransfer(11155111,contract)).rows[0].id,queued);
    await sql.query('update ticket_transfers set tx_hash=$1 where id=$2',['0x'+'2'.repeat(64),queued]);
    await sql.query('select confirm_outsyd_transfer($1,$2)',[queued,lease]);
    assert.deepEqual((await sql.query('select owner_did,owner_wallet from tickets where id=$1',[multi])).rows,[{owner_did:profileDid,owner_wallet:recipient}]);
    const mergePreferences = async (did,value)=> (await sql.query(
      'select merge_outsyd_member_preferences($1,$2) as preferences',[did,value],
    )).rows[0].preferences;
    assert.deepEqual(await mergePreferences(profileDid,{localEventsOnly:true}),{localEventsOnly:true});
    await sql.query('update member_settings set read_through=now() where privy_did=$1',[profileDid]);
    assert.deepEqual(await mergePreferences(profileDid,{interestsOnly:true,payments:false}),{
      localEventsOnly:true,interestsOnly:true,payments:false,
    });
    assert.deepEqual(await mergePreferences(profileDid,{notificationSound:false}),{
      localEventsOnly:true,interestsOnly:true,payments:false,notificationSound:false,
    });
    assert.deepEqual(await mergePreferences(bulkBuyer,{eventNews:false}),{eventNews:false});
    assert.deepEqual(await mergePreferences(profileDid,{localEventsOnly:false}),{
      localEventsOnly:false,interestsOnly:true,payments:false,notificationSound:false,
    });
    await sql.query('update member_settings set deactivated_at=now() where privy_did=$1',[profileDid]);
    assert.equal(await mergePreferences(profileDid,{payments:true}),null);
    const {rows:[savedSettings]} = await sql.query('select preferences,read_through from member_settings where privy_did=$1',[profileDid]);
    assert.deepEqual(savedSettings.preferences,{localEventsOnly:false,interestsOnly:true,payments:false,notificationSound:false});
    assert.ok(savedSettings.read_through);
    await sql.exec('reset role; set role anon;');
    await assert.rejects(sql.query('select * from orders'), /permission denied/);
    await assert.rejects(sql.query('select * from profiles'), /permission denied/);
    await assert.rejects(sql.query('select * from collectible_offers'), /permission denied/);
    await assert.rejects(sql.query('select * from member_settings'), /permission denied/);
    await assert.rejects(mergePreferences(profileDid,{payments:true}), /permission denied/);
    await assert.rejects(sql.query('select * from claim_outsyd_ticket($1)',[lease]), /permission denied/);
  } finally {
    await sql.close();
  }
});
