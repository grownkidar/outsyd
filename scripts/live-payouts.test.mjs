import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('live settlement, payout and ticket eligibility remain linked to verified records',async()=>{
  const db = new PGlite();
  const promoter = 'did:privy:live-payout-owner';
  const reviewer = 'did:privy:live-payout-reviewer';
  const buyer = 'did:privy:live-payout-buyer';
  const recipient = 'did:privy:live-payout-receiver';
  const wallet = '0x'+'1'.repeat(40);
  const otherWallet = '0x'+'3'.repeat(40);
  const contract = '0x'+'2'.repeat(40);
  const get = async (text,values=[])=>(await db.query(text,values)).rows[0];
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])`);
    for (const file of readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    }
    await get("insert into profiles(privy_did,details) values($1,$2)",[promoter,{fullName:'Ada Chika Okoye',username:'live_payout_owner',
      phone:'+2348000000000',address:'Example Street',city:'Lagos',dateOfBirth:'1992-02-11',gender:'female'}]);
    await get("select outsyd_submit_organizer($1,'live','live_payout_owner','Lagos',$2)",[promoter,{name:'Live payout fixture',description:'An isolated payout test fixture.'}]);
    await get("insert into pro_premium_access_grants(privy_did,domain,plan,expires_at,reason) values($1,'live','premium',now()+interval '2 days','Fixture only')",[promoter]);
    const {id:event} = await get(`insert into events(slug,title,description,starts_at,venue,city,category,image_url,published,is_test,promoter_did,ratings_enabled,max_tickets_per_user)
      values('live-payout-test','Live payout test','A payout fixture',now()+interval '7 days','Venue','Lagos','Music','/cover.webp',true,false,$1,true,5) returning id`,[promoter]);
    const {id:tier} = await get("insert into ticket_types(event_id,name,price_kobo,capacity) values($1,'Regular',200000,20) returning id",[event]);
    const {id:freeTier} = await get("insert into ticket_types(event_id,name,price_kobo,capacity) values($1,'VIP',0,20) returning id",[event]);
    await db.exec('set role service_role');
    const destination = name=>get("select outsyd_save_live_payout_destination($1,$2,'Test Bank','4321','RCP_verify123') as id",[promoter,name]);
    await assert.rejects(destination('Ada Chika Okoye'),/verified legal name/);
    await db.exec('reset role');
    await get("insert into live_payout_identities(promoter_did,legal_name,verified_by) values($1,'Ada Chika Okoye',$2)",[promoter,reviewer]);
    await db.exec('set role service_role');
    await assert.rejects(destination('John Doe'),/must match/);
    const {id:bank} = await destination('OKOYE ADA CHIKA');
    const report = async ()=> (await get("select outsyd_promoter_earnings($1,'live',null,0) as report",[promoter])).report;
    const place = (id,amount=100000)=>get('select outsyd_request_live_payout($1,$2,$3,$4) as status',[promoter,id,bank,amount]);
    const manage = (actor,id,action)=>get('select outsyd_manage_live_payout($1,$2,$3,null) as result',[actor,id,action]);
    async function buy(did,{late=false,finance=true}={}) {
      const id = randomUUID();
      const ref = 'paystack:outsyd-'+id;
      const token = BigInt('0x'+id.replaceAll('-','')).toString();
      const {expires_at} = await get("select * from outsyd_reserve_quoted_ticket_order($1,$2,$3,$4,'card',8453,null,1,null,'live',$5,200000)",[id,tier,did,wallet,finance]);
      const paidAt = late ? new Date(Date.parse(expires_at)+1000).toISOString() : null;
      if (finance) await get("select outsyd_confirm_ticket_charge($1,$2,coalesce($3,now()),$4,$5,'live',200000,3000)",[id,ref,paidAt,contract,token]);
      else await get('select settle_outsyd_order($1,$2,now(),$3,$4)',[id,ref,contract,token]);
      return {id,ref};
    }
    const paid = await buy(buyer);
    const post = (amount=200000,fee=3000)=>get("select outsyd_post_live_ticket_settlement($1,'1234',now(),$2,$3)",[paid.id,amount,fee]);
    await assert.rejects(place(randomUUID()),/exceeds your available/);
    await assert.rejects(post(200001),/does not match/);
    await post();
    await post();
    assert.equal((await report()).transactions[0].status,'settled');
    assert.equal((await report()).totals.availableKobo,'193000');
    assert.equal((await report()).totals.netEarningsKobo,'193000');
    const id = randomUUID();
    await assert.rejects(place(id,4900),/between NGN 50/);
    await place(id);
    assert.equal((await place(id)).status,'pending');
    assert.equal((await report()).totals.availableKobo,'93000');
    await assert.rejects(place(randomUUID()),/exceeds your available/);
    await assert.rejects(manage(promoter,id,'approved'),/Another finance admin/);
    await manage(reviewer,id,'approved');
    await get('select outsyd_live_settlement_adjustment($1,true)',[paid.id]);
    await assert.rejects(manage(reviewer,id,'send'),/sufficient settled funds/);
    await get('select outsyd_live_settlement_adjustment($1,false)',[paid.id]);
    assert.equal((await manage(reviewer,id,'send')).result.recipient,'RCP_verify123');
    await assert.rejects(manage(reviewer,id,'retry'),/request changed/);
    await assert.rejects(get("select outsyd_record_live_transfer($1,'RCP_mismatch',100000,'TRF_verify123','success')",[id]),/does not match/);
    await get("select outsyd_record_live_transfer($1,'RCP_verify123',100000,'TRF_verify123','success')",[id]);
    assert.equal((await report()).totals.paidOutKobo,'100000');
    assert.equal((await report()).totals.availableKobo,'93000');

    const rateStatus = async (did)=> (await get('select can_rate from outsyd_event_member_rating_status($1,$2,false)',[event,did])).can_rate;
    assert.equal(await rateStatus(buyer),true);
    await get('update tickets set owner_did=$2,owner_wallet=$3,minted_at=now(),mint_hash=$4 where id=$1',[paid.id,recipient,otherWallet,'0x'+'4'.repeat(64)]);
    assert.equal(await rateStatus(buyer),false);
    assert.equal(await rateStatus(recipient),true);
    const free = randomUUID();
    await get("select outsyd_claim_free_tickets($1,$2,$3,$4,1,'live',8453,$5)",[free,freeTier,buyer,wallet,contract]);
    assert.equal(await rateStatus(buyer),true);
    assert.equal((await get("select reason from outsyd_rating_eligibility($1,$2,false,'{}'::text[])",[event,promoter])).reason,'organizer');
    await get("select outsyd_record_ticket_refund($1,'live',$2,'101',100000,null)",[paid.id,paid.ref]);
    assert.equal(await rateStatus(recipient),true);
    await get("select outsyd_record_ticket_refund($1,'live',$2,'102',100000,null)",[paid.id,paid.ref]);
    assert.equal(await rateStatus(recipient),false);
    assert.equal((await report()).totals.availableKobo,'0');
    await assert.rejects(get("select outsyd_activate_ticket($1,$2,$3,$4,null,'infinity'::timestamptz)",[promoter,event,paid.id,otherWallet]),/not valid for this event/);
    assert.equal((await get('select revoked_at is not null as revoked from tickets where id=$1',[paid.id])).revoked,true);

    const legacy = await buy('did:privy:legacy-live-buyer',{finance:false});
    assert.equal((await report()).transactions.find(row=>row.id===legacy.id).status,'legacy_sale');
    await get("select outsyd_track_legacy_ticket_adjustment($1,'live',200000,$2)",[legacy.id,legacy.ref]);
    await get("select outsyd_record_ticket_refund($1,'live',$2,'444',200000,null)",[legacy.id,legacy.ref]);
    assert.equal((await report()).transactions.find(row=>row.id===legacy.id).status,'refunded');
    const late = await buy('did:privy:late-live-buyer',{late:true});
    assert.equal((await get('select id from tickets where order_id=$1',[late.id])),undefined);
    assert.equal((await get("select status from outsyd_ticket_payment_reviews('live','did:privy:late-live-buyer')")).status,'payment_review');
    assert.equal(await get("select * from outsyd_ticket_payment_reviews('test','did:privy:late-live-buyer')"),undefined);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(place(randomUUID()),/permission denied/);
    await assert.rejects(post(),/permission denied/);
  } finally { await db.close(); }
});
