import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { payoutAmountKobo } from '../lib/payouts.ts';

test('payout input represents whole kobo and respects the request range',()=>{
  assert.equal(payoutAmountKobo('1000'),100000);
  assert.equal(payoutAmountKobo('1000.05'),100005);
  assert.equal(payoutAmountKobo('21474836.47'),2147483647);
  for (const input of ['0','-1000','1000.001','1e3','21474836.48','']) assert.equal(payoutAmountKobo(input),null);
});

test('test payout requests bind the bank destination, reserve funds once, and recheck finance approval',async()=>{
  const sql = new PGlite();
  try {
    await sql.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    `);
    for (const file of readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort()) {
      await sql.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    }
    const owner = 'did:privy:payout-owner';
    const other = 'did:privy:payout-other';
    const reviewer = 'did:privy:finance-reviewer';
    const buyer = 'did:privy:payout-buyer';
    const name = 'Ada Chika Okoye';
    const wallet = '0x'+'1'.repeat(40);
    const contract = '0x'+'2'.repeat(40);
    const profile = {fullName:name,username:'payout_owner',phone:'+2348000000000',address:'Example Street',city:'Lagos',
      dateOfBirth:'1992-02-11',gender:'female'};
    await sql.query('insert into profiles (privy_did,details) values ($1,$2)',[owner,profile]);
    for (const [did,slug] of [[owner,'payout_owner'],[other,'payout_other']]) {
      await sql.query("select outsyd_submit_organizer($1,'test',$2,'Lagos',$3)",[did,slug,{name:'Payout fixture',description:'A test promoter profile.'}]);
    }
    const seedSale = async (slug,domain,disposition)=>{
      const {rows:[listing]} = await sql.query(`insert into events (slug,title,description,starts_at,venue,city,category,image_url,published,is_test,promoter_did)
        values ($1,'Payout test','A payout fixture',now()+interval '7 days','Venue','Lagos','Music','/cover.webp',true,$2,$3) returning id`,[slug,domain==='test',owner]);
      const {rows:[tier]} = await sql.query("insert into ticket_types (event_id,name,price_kobo,capacity) values ($1,'Regular',2000000,10) returning id",[listing.id]);
      const order = randomUUID();
      await sql.query("select outsyd_reserve_financed_ticket_order($1,$2,$3,$4,'card',84532,null,1,null,$5)",[order,tier.id,buyer,wallet,domain]);
      await sql.query('select outsyd_confirm_ticket_charge($1,$2,now(),$3,$4,$5,2000000,40000)',[
        order,'paystack:outsyd-'+order,contract,BigInt('0x'+order.replaceAll('-','')).toString(),domain,
      ]);
      await sql.query(`insert into test_payout_clearances (order_id,settlement_reference,disposition,cleared_kobo,promoter_processing_fee_kobo)
        values ($1,$2,$3,1920000,40000)`,[order,'fixture-'+slug,disposition]);
      return order;
    };
    const retained = await seedSale('payout-retained','test','retained');
    await seedSale('payout-direct','test','direct');
    await seedSale('payout-live','live','retained');
    const workspace = async (did=owner)=>(await sql.query('select outsyd_test_payout_workspace($1) as state',[did])).rows[0].state;
    const bank = async (beneficiary=name)=>(await sql.query(
      "select outsyd_save_test_payout_destination($1,$2,'Test Bank','4321') as id",[owner,beneficiary],
    )).rows[0].id;
    const reserve = async (id,destination,amount,did=owner)=>(await sql.query(
      'select outsyd_request_test_payout($1,$2,$3,$4) as status',[did,id,destination,amount],
    )).rows[0].status;
    const review = async (id,decision,note=null,actor=reviewer)=>(await sql.query(
      'select outsyd_review_test_payout($1,$2,$3,$4) as status',[actor,id,decision,note],
    )).rows[0].status;

    await sql.exec('set role service_role');
    assert.equal((await workspace()).availableKobo,'1920000');
    assert.equal((await workspace(other)).availableKobo,'0');
    assert.equal(await workspace(buyer),null);
    assert.equal((await workspace()).destination,null);
    await assert.rejects(sql.query('update test_payout_clearances set cleared_kobo=2000000 where order_id=$1',[retained]),/permission denied/);
    await assert.rejects(bank('John Doe'),/must match/);
    const destination = await bank('  OKOYE   ADA Chika  ');
    assert.equal((await workspace()).destination.lastFour,'4321');
    assert.doesNotMatch(JSON.stringify(await workspace()),/account_number|did:privy:/);
    for (let attempt=0;attempt<5;attempt++) {
      assert.equal((await sql.query('select outsyd_allow_test_bank_check($1) as allowed',[owner])).rows[0].allowed,true);
    }
    assert.equal((await sql.query('select outsyd_allow_test_bank_check($1) as allowed',[owner])).rows[0].allowed,false);
    await assert.rejects(reserve(randomUUID(),destination,99999),/minimum/);
    await assert.rejects(reserve(randomUUID(),destination,100000,other),/Verify a bank account/);

    const ids = [randomUUID(),randomUUID()];
    const concurrent = await Promise.allSettled(ids.map(id=>reserve(id,destination,1200000)));
    assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);
    const accepted = ids[concurrent.findIndex(result=>result.status==='fulfilled')];
    assert.equal(await reserve(accepted,destination,1200000),'pending');
    await assert.rejects(reserve(accepted,destination,100000),/already in use/);
    assert.equal((await workspace()).availableKobo,'720000');
    assert.equal((await workspace()).reservedKobo,'1200000');
    assert.equal((await workspace()).requests.length,1);
    await assert.rejects(review(accepted,'approved',null,owner),/own payment request/);

    await sql.query("select outsyd_record_ticket_refund($1,'test',$2,'41',1500000,null)",[retained,'paystack:outsyd-'+retained]);
    await assert.rejects(review(accepted,'approved'),/no longer cover/);
    await assert.rejects(review(accepted,'rejected'),/Enter a reason/);
    assert.equal(await review(accepted,'rejected','Cleared test funds were reduced.'),'rejected');
    assert.equal((await workspace()).availableKobo,'450000');
    assert.doesNotMatch(JSON.stringify(await workspace()),/Cleared test funds were reduced/);

    const changed = randomUUID();
    assert.equal(await reserve(changed,destination,400000),'pending');
    const replacement = await bank();
    assert.notEqual(replacement,destination);
    await assert.rejects(review(changed,'approved'),/destination changed/);
    assert.equal(await review(changed,'rejected','Verified destination changed.'),'rejected');
    const approved = randomUUID();
    assert.equal(await reserve(approved,replacement,400000),'pending');
    assert.equal(await review(approved,'approved'),'approved');
    assert.equal(await review(approved,'approved'),'approved');
    await assert.rejects(review(approved,'rejected','A second decision.'),/already been reviewed/);
    assert.equal((await workspace()).availableKobo,'50000');
    assert.equal((await workspace()).reservedKobo,'400000');
    await assert.rejects(sql.query('update test_payout_requests set amount_kobo=100000 where id=$1',[approved]),/permission denied/);

    const prepare = async (id,retry=false,actor=reviewer)=>(await sql.query(
      'select outsyd_prepare_test_payout_transfer($1,$2,$3) as attempt',[actor,id,retry],
    )).rows[0].attempt;
    const record = async (attempt,status,{domain='test',amount=attempt.amount,recipient=attempt.recipient,code='TRF_test'}={})=>(await sql.query(
      'select outsyd_record_test_payout_transfer($1,$2,$3,$4,$5,$6) as status',
      [attempt.reference,domain,amount,recipient,code,status],
    )).rows[0].status;
    const cancel = async id=>(await sql.query('select outsyd_cancel_unsent_test_payout($1,$2) as status',[reviewer,id])).rows[0].status;
    const testRecipient = 'RCP_sample';
    await assert.rejects(prepare(approved),/must verify/);
    assert.equal(await cancel(approved),'cancelled');
    assert.equal((await workspace()).availableKobo,'450000');
    await assert.rejects(prepare(approved),/Approve/);
    const {rows:[bankReady]} = await sql.query("select outsyd_save_test_transfer_destination($1,$2,'Test Bank','4321',$3) as id",
      [owner,name,testRecipient]);
    assert.equal((await workspace()).destination.transferReady,true);
    assert.doesNotMatch(JSON.stringify(await workspace()),/RCP_sample/);

    const nextApproved = async ()=>{
      const id = randomUUID();
      await reserve(id,bankReady.id,100000);
      await review(id,'approved');
      return id;
    };
    const transferId = await nextApproved();
    await assert.rejects(prepare(transferId,false,owner),/own payment request/);
    const attempts = await Promise.all([prepare(transferId),prepare(transferId)]);
    assert.equal(attempts.filter(attempt=>attempt.start).length,1);
    const [attempt] = attempts;
    assert.equal(attempt.reference,'out-test-pay-'+transferId);
    assert.equal(attempts[1].reference,attempt.reference);
    assert.equal((await workspace()).availableKobo,'350000');
    assert.equal((await workspace()).requests.find(item=>item.id===transferId).status,'processing');
    await assert.rejects(cancel(transferId),/no transfer attempt/);
    await assert.rejects(prepare(transferId,true),/last minute/);
    for (const mismatch of [{domain:'live'},{amount:200000},{recipient:'RCP_other'}]) {
      await assert.rejects(record(attempt,'success',mismatch),/does not match/);
    }
    assert.equal(await record(attempt,'otp'),'processing');
    assert.equal(await record(attempt,'success'),'completed');
    assert.equal(await record(attempt,'success'),'completed');
    assert.equal(await record(attempt,'pending'),'completed');
    await assert.rejects(record(attempt,'reversed',{code:'TRF_other'}),/does not match/);
    assert.equal((await workspace()).paidKobo,'100000');
    assert.equal((await workspace()).reservedKobo,'0');
    assert.equal((await workspace()).availableKobo,'350000');
    assert.equal(await record(attempt,'reversed'),'reversed');
    assert.equal(await record(attempt,'success'),'reversed');
    assert.equal((await workspace()).paidKobo,'0');
    assert.equal((await workspace()).availableKobo,'450000');
    const {rows:[milestones]} = await sql.query('select completed_at,reversed_at from test_payout_transfers where payout_id=$1',[transferId]);
    assert.ok(milestones.completed_at && milestones.reversed_at);

    const failedId = await nextApproved();
    const failedAttempt = await prepare(failedId);
    assert.equal(await record(failedAttempt,'failed'),'failed');
    assert.equal(await record(failedAttempt,'pending'),'failed');
    assert.equal(await record(failedAttempt,'reversed'),'reversed');
    assert.equal((await workspace()).availableKobo,'450000');
    const retryId = await nextApproved();
    const firstAttempt = await prepare(retryId);
    await sql.query("update test_payout_transfers set last_submission_at=now()-interval '61 seconds' where payout_id=$1",[retryId]);
    const retryAttempt = await prepare(retryId,true);
    assert.equal(retryAttempt.reference,firstAttempt.reference);
    assert.equal(retryAttempt.start,true);
    await assert.rejects(prepare(retryId,true),/last minute/);

    for (const role of ['anon','authenticated']) {
      await sql.exec('reset role; set role '+role);
      await assert.rejects(workspace(),/permission denied/);
      await assert.rejects(reserve(randomUUID(),replacement,100000),/permission denied/);
      await assert.rejects(review(approved,'approved'),/permission denied/);
      await assert.rejects(sql.query('select * from test_payout_destinations'),/permission denied/);
      await assert.rejects(prepare(transferId),/permission denied/);
      await assert.rejects(record(attempt,'success'),/permission denied/);
      await assert.rejects(sql.query('select * from test_payout_request_status'),/permission denied/);
    }
  } finally { await sql.close(); }
});
