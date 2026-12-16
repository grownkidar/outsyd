import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { calculateTicketCommission } from '../lib/ticket-commission.ts';
import { formatEarningsTotal } from '../lib/earnings.ts';

test('earnings totals preserve every kobo beyond JavaScript number precision', () => {
  assert.equal(formatEarningsTotal('900719925474099399'), '₦9,007,199,254,740,993.99');
  assert.equal(formatEarningsTotal('-1'), '-₦0.01');
  assert.equal(formatEarningsTotal('0'), '₦0');
});

test('ticket finance snapshots and ledger preserve checkout, reconcile adjustments, and withhold uncleared funds', async () => {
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

    const promoter = 'did:privy:finance-promoter';
    const buyer = 'did:privy:finance-buyer';
    const wallet = '0x'+'1'.repeat(40);
    const contract = '0x'+'2'.repeat(40);
    await sql.query("select outsyd_submit_organizer($1,'test','finance_promoter','Lagos',$2)",[
      promoter,{name:'Finance promoter',description:'Tickets for finance tests.'},
    ]);
    await sql.query(`insert into pro_premium_access_grants(privy_did,domain,expires_at,reason)
      values ($1,'test',now()+interval '30 days','Finance test fixture')`,[promoter]);
    const {rows:[event]} = await sql.query(`insert into events
      (slug,title,description,starts_at,venue,city,category,image_url,published,is_test,promoter_did,max_tickets_per_user,max_tickets_per_transaction)
      values ('finance-test','Finance Test','A finance fixture',now()+interval '7 days','Venue','Lagos','Music','/cover.webp',true,true,$1,10,10)
      returning id`,[promoter]);
    const {rows:[tier]} = await sql.query(`insert into ticket_types(event_id,name,price_kobo,capacity)
      values ($1,'Regular',125001,100) returning id`,[event.id]);
    await sql.query("insert into promoter_discounts(event_id,code,percent,max_uses) values($1,'SAVE20',20,10)",[event.id]);
    const reserveLegacy = id => sql.query("select outsyd_reserve_event_checkout($1,$2,$3,$4,'card',84532,null,1,null)",[id,tier.id,buyer,wallet]);
    const reserve = (id,{domain='test',quantity=1,promo=null}={})=>sql.query(
      "select * from outsyd_reserve_financed_ticket_order($1,$2,$3,$4,'card',84532,null,$5,$6,$7)",
      [id,tier.id,buyer,wallet,quantity,promo,domain]);
    const ref = id => 'paystack:outsyd-'+id;
    const confirm = (id,amount,fee,{domain='test',paidAt=null}={}) => sql.query(
      'select outsyd_confirm_ticket_charge($1,$2,coalesce($3,now()),$4,$5,$6,$7,$8) as status',
      [id,ref(id),paidAt,contract,BigInt('0x'+id.replaceAll('-','')).toString(),domain,amount,fee]);
    const refund = (id,providerId,amount,disputeId=null,domain='test') => sql.query(
      'select outsyd_record_ticket_refund($1,$2,$3,$4,$5,$6)',[id,domain,ref(id),providerId,amount,disputeId]);
    const dispute = (id,providerId,kind,amount=0) => sql.query(
      "select outsyd_record_ticket_dispute($1,'test',$2,$3,$4,$5)",[id,ref(id),providerId,kind,amount]);
    const position = async id => (await sql.query(`select financial_status,available_kobo::int,gross_sales_kobo::int,
      refunded_kobo::int,commission_kobo::int,processing_fee_kobo::int,review_kobo::int from ticket_finance_positions where order_id=$1`,[id])).rows[0];
    const entries = async (id,kind) => (await sql.query(`select provider_reference,amount_kobo,commission_kobo from ticket_finance_entries
      where order_id=$1 and kind=$2 order by provider_reference`,[id,kind])).rows;

    await sql.exec('set role service_role');
    const legacy = randomUUID();
    await reserveLegacy(legacy);
    assert.equal((await reserve(legacy)).rows[0].ticket_finance_policy,null);
    assert.equal(await position(legacy),undefined);
    await assert.rejects(reserve(randomUUID(),{domain:'live'}),/Invalid payment environment/);

    const id = randomUUID();
    const {rows:[order]} = await reserve(id,{quantity:4,promo:'SAVE20'});
    assert.equal(order.price_kobo,400003);
    const expected = calculateTicketCommission({...order,status:'paid'});
    const {rows:[snapshot]} = await sql.query('select * from ticket_finance_orders where order_id=$1',[id]);
    assert.equal(order.ticket_finance_policy,expected.policyVersion);
    assert.equal(snapshot.promoter_did,promoter);
    assert.equal(snapshot.domain,'test');
    assert.equal(snapshot.commission_kobo,expected.commissionKobo);
    assert.deepEqual(snapshot.ticket_paid_kobo,expected.tickets.map(ticket=>ticket.paidAmountKobo));
    assert.deepEqual(snapshot.ticket_commission_kobo,expected.tickets.map(ticket=>ticket.commissionKobo));
    assert.equal((await position(id)).financial_status,'awaiting_payment');
    await assert.rejects(sql.query('update ticket_finance_orders set commission_kobo=0 where order_id=$1',[id]),/permission denied/);

    await sql.query(`insert into workspace_maintenance (domain,active,updated_by) values ('test',true,$1)`,[promoter]);
    await assert.rejects(reserveLegacy(randomUUID()),/New ticket purchases are paused/);
    await assert.rejects(reserve(randomUUID()),/New ticket purchases are paused/);
    assert.equal((await reserve(id,{quantity:4,promo:'SAVE20'})).rows[0].id,id);

    await assert.rejects(confirm(id,order.price_kobo-1,1000),/snapshot/);
    await assert.rejects(confirm(id,order.price_kobo,1000,{domain:'live'}),/snapshot/);
    assert.equal((await confirm(id,order.price_kobo,null)).rows[0].status,'paid');
    assert.equal((await position(id)).financial_status,'awaiting_processing_fee');
    await Promise.all([confirm(id,order.price_kobo,14000),confirm(id,order.price_kobo,14000)]);
    assert.equal((await entries(id,'sale')).length,1);
    assert.equal((await entries(id,'processing_fee')).length,1);
    await assert.rejects(confirm(id,order.price_kobo,14001),/fee differs/);
    assert.equal((await sql.query('select count(*)::int as total from tickets where order_id=$1',[id])).rows[0].total,4);
    await sql.exec("update workspace_maintenance set active=false where domain='test'");
    assert.deepEqual(await position(id),{
      financial_status:'awaiting_settlement',available_kobo:0,gross_sales_kobo:400003,
      refunded_kobo:0,commission_kobo:8000,processing_fee_kobo:14000,review_kobo:0,
    });

    await dispute(id,'100','dispute_open');
    await dispute(id,'100','dispute_open');
    assert.equal((await position(id)).financial_status,'dispute_review');
    assert.equal((await entries(id,'dispute_open')).length,1);
    await dispute(id,'100','dispute_closed');
    assert.equal((await position(id)).financial_status,'awaiting_settlement');
    await dispute(id,'200','dispute_refund_pending',100001);
    await dispute(id,'200','dispute_open');
    assert.equal((await position(id)).financial_status,'dispute_review');
    await assert.rejects(refund(id,'101',50000,'200','live'),/Invalid verified ticket refund/);
    await Promise.all([refund(id,'101',50000,'200'),refund(id,'101',50000,'200')]);
    assert.equal((await entries(id,'refund'))[0].commission_kobo,1000);
    assert.equal((await entries(id,'refund')).length,1);
    await assert.rejects(refund(id,'101',50001,'200'),/differs/);
    assert.equal((await position(id)).financial_status,'dispute_review');
    await refund(id,'102',50001,'200');
    assert.equal((await position(id)).commission_kobo,6000);
    assert.equal((await position(id)).financial_status,'awaiting_settlement');
    await assert.rejects(refund(id,'103',300003),/exceed/);
    await refund(id,'103',300002);
    assert.deepEqual(await position(id),{
      financial_status:'refunded',available_kobo:0,gross_sales_kobo:400003,
      refunded_kobo:400003,commission_kobo:0,processing_fee_kobo:14000,review_kobo:0,
    });
    await assert.rejects(sql.query("delete from ticket_finance_entries where order_id=$1 and kind='refund'",[id]),/permission denied/);

    const lateId = randomUUID();
    const {rows:[late]} = await reserve(lateId);
    const afterExpiry = new Date(Date.parse(late.expires_at)+1000).toISOString();
    assert.equal((await confirm(lateId,late.price_kobo,0,{paidAt:afterExpiry})).rows[0].status,'payment_review');
    assert.deepEqual(await position(lateId),{
      financial_status:'payment_review',available_kobo:0,gross_sales_kobo:0,refunded_kobo:0,
      commission_kobo:0,processing_fee_kobo:0,review_kobo:late.price_kobo,
    });
    await refund(lateId,'300',late.price_kobo);
    assert.equal((await position(lateId)).financial_status,'refunded');

    const report = async (did,domain='test',eventId=null,page=0) => (await sql.query(
      'select outsyd_promoter_earnings($1,$2,$3,$4) as report',[did,domain,eventId,page],
    )).rows[0].report;
    assert.equal(await report(buyer),null);
    const {rows:[secondEvent]} = await sql.query(`insert into events
      (slug,title,description,starts_at,venue,city,category,image_url,published,is_test,promoter_did)
      values ('finance-filter-event','Second event','A finance fixture',now()+interval '8 days','Venue','Lagos','Music','/cover.webp',true,true,$1)
      returning id`,[promoter]);
    const {rows:[secondTier]} = await sql.query(`insert into ticket_types(event_id,name,price_kobo,capacity)
      values ($1,'Regular',90000,100) returning id`,[secondEvent.id]);
    const recent = randomUUID();
    await sql.query("select outsyd_reserve_financed_ticket_order($1,$2,$3,$4,'card',84532,null,1,null,'test')",[
      recent,secondTier.id,buyer,wallet,
    ]);
    await confirm(recent,90000,null);
    await reserve(randomUUID());
    const fullReport = await report(promoter);
    assert.deepEqual(fullReport.events,[{id:event.id,title:'Finance Test'},{id:secondEvent.id,title:'Second event'}]);
    assert.equal(fullReport.count,3);
    assert.equal(fullReport.transactions[0].id,lateId);
    assert.equal(fullReport.totals.grossSalesKobo,'490003');
    assert.equal(fullReport.totals.unreconciledPaymentsKobo,'90000');
    assert.equal(fullReport.totals.commissionKobo,'1800');
    assert.equal(fullReport.totals.processingFeeKobo,'14000');
    assert.equal(fullReport.totals.unverifiedFeeCount,1);
    assert.equal(fullReport.totals.netEarningsKobo,null);
    assert.equal(fullReport.totals.availableKobo,'0');
    assert.equal(fullReport.totals.payoutsPendingKobo,null);
    assert.doesNotMatch(JSON.stringify(fullReport),/did:privy:|paystack:|wallet_address/);

    const filtered = await report(promoter,'test',secondEvent.id);
    assert.equal(filtered.count,1);
    assert.equal(filtered.totals.grossSalesKobo,'90000');
    assert.equal(filtered.totals.processingFeeKobo,null);
    assert.deepEqual(filtered.transactions.map(row=>row.id),[recent]);
    const emptyPage = await report(promoter,'test',null,1);
    assert.equal(emptyPage.count,3);
    assert.deepEqual(emptyPage.transactions,[]);
    await assert.rejects(report(promoter,'test',null,-1),/Invalid earnings request/);

    const otherPromoter = 'did:privy:other-finance-promoter';
    await sql.query("select outsyd_submit_organizer($1,'test','other_finance','Lagos',$2)",[
      otherPromoter,{name:'Other promoter',description:'Another promoter for access tests.'},
    ]);
    const outsider = await report(otherPromoter,'test',event.id);
    assert.equal(outsider.count,0);
    assert.deepEqual(outsider.events,[]);
    assert.deepEqual(outsider.transactions,[]);
    assert.equal(await report(promoter,'live'),null);
    await sql.query("select outsyd_submit_organizer($1,'live','finance_promoter','Lagos',$2)",[
      promoter,{name:'Finance promoter',description:'Tickets for finance tests.'},
    ]);
    assert.equal((await report(promoter,'live')).count,0);
    await sql.query("select outsyd_change_member_state($1,true,'deactivate')",[otherPromoter]);
    assert.equal(await report(otherPromoter),null);

    for (const role of ['anon','authenticated']) {
      await sql.exec('reset role; set role '+role);
      await assert.rejects(position(id),/permission denied/);
      await assert.rejects(report(promoter),/permission denied/);
      await assert.rejects(refund(id,'400',1),/permission denied/);
      await assert.rejects(reserve(randomUUID()),/permission denied/);
    }
  } finally {
    await sql.close();
  }
});
