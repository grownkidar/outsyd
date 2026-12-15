import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import { preferenceDefaults } from '../lib/activity.ts';

test('Web Push subscriptions and delivery records are private and workspace-scoped',async()=>{
  const sql = new PGlite();
  try {
    await sql.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await sql.exec(readFileSync('supabase/migrations/20261215195336_web_push_delivery.sql','utf8'));
    await sql.exec('set role authenticated');
    await assert.rejects(sql.query('select * from web_push_subscriptions'),/permission denied/);
    await assert.rejects(sql.query("select * from outsyd_claim_web_push('live',10)"),/permission denied/);
    await sql.exec('set role service_role');
    const bind = async (domain,did,endpoint,city=null)=>(await sql.query(
      'select outsyd_bind_web_push($1,$2,$3,$4,$5,$6) as bound',[domain,did,endpoint,'public-key','auth-key',city],
    )).rows[0].bound;
    const claim = async domain=>(await sql.query('select * from outsyd_claim_web_push($1,10)',[domain])).rows;
    assert.equal(await bind('test','did:test','https://fcm.googleapis.com/test','Lagos'),true);
    assert.equal(await bind('live','did:live','https://fcm.googleapis.com/live'),true);
    assert.equal(await bind('live','did:test','https://fcm.googleapis.com/test'),false);
    assert.equal(await bind('test','did:other','https://fcm.googleapis.com/test'),false);
    const [sub] = await claim('test');
    assert.equal(sub.privy_did,'did:test');
    assert.equal(sub.home_city,'Lagos');
    assert.equal((await claim('test')).length,0);
    assert.equal((await claim('live'))[0].privy_did,'did:live');
    assert.equal(await bind('test','did:test',sub.endpoint,'Uyo'),true);
    await sql.query("insert into web_push_deliveries (subscription_id,notice_id) values ($1,'ticket:1')",[sub.id]);
    await assert.rejects(sql.query("insert into web_push_deliveries (subscription_id,notice_id) values ($1,'ticket:1')",[sub.id]),/duplicate key/);
    await sql.query('delete from web_push_subscriptions where id=$1',[sub.id]);
    assert.equal((await sql.query('select * from web_push_deliveries')).rows.length,0);
  } finally { await sql.close(); }
});

test('ticket and event alerts remain enabled by default and the worker displays the Outsyd logo',async()=>{
  assert.equal(preferenceDefaults.tickets,true);
  assert.equal(preferenceDefaults.eventNews,true);
  const events = new Map();
  const displayed = [];
  const opened = [];
  const self = {
    addEventListener:(name,listener)=>events.set(name,listener),
    location:{origin:'https://outsyd.example'},
    registration:{showNotification:async (title,options)=>displayed.push({title,...options})},
    clients:{matchAll:async()=>[],openWindow:async target=>opened.push(target)},
  };
  runInNewContext(readFileSync('public/push-sw.js','utf8'),{self,URL});
  async function dispatch(name,event) {
    let waiting;
    events.get(name)({...event,waitUntil:work=>{waiting=work;}});
    await waiting;
  }
  await dispatch('push',{data:{json:()=>({id:'ticket:1',title:'Your ticket is ready',href:'/tickets?ticket=1',silent:true})}});
  assert.equal(displayed[0].title,'Your ticket is ready');
  assert.equal(displayed[0].icon,'/pwa/icon-192.png');
  assert.equal(displayed[0].tag,'ticket:1');
  assert.equal(displayed[0].silent,true);
  await dispatch('notificationclick',{notification:{data:displayed[0].data,close(){}}});
  await dispatch('notificationclick',{notification:{data:{href:'https://other.example'},close(){}}});
  assert.deepEqual(opened,['https://outsyd.example/tickets?ticket=1','https://outsyd.example/notifications']);
});
