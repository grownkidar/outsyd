import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import { preferenceDefaults } from '../lib/activity.ts';
import scheduleWebPush from '../netlify/functions/web-push-schedule.mjs';

test('Web Push subscriptions and delivery records are private and workspace-scoped',async()=>{
  const sql = new PGlite();
  try {
    await sql.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    for (const file of [
      '20261213041541_outsyd_ticketing.sql',
      '20261215184153_workspace_maintenance.sql',
      '20261215195336_web_push_delivery.sql',
      '20261215225554_workspace_ticket_scope_maintenance_and_push_limits.sql',
      '20261216032559_notification_device_management.sql',
    ]) await sql.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    await sql.exec('set role authenticated');
    await assert.rejects(sql.query('select * from web_push_subscriptions'),/permission denied/);
    await assert.rejects(sql.query("select * from outsyd_claim_web_push('live',10)"),/permission denied/);
    await sql.exec('set role service_role');
    const bind = async (domain,did,endpoint,city=null)=>(await sql.query(
      'select outsyd_bind_web_push($1,$2,$3,$4,$5,$6) as bound',[domain,did,endpoint,'public-key','auth-key',city],
    )).rows[0].bound;
    const claim = async domain=>(await sql.query('select * from outsyd_claim_web_push($1,10)',[domain])).rows;
    const sync = async (domain,did,endpoint,enable=false)=>(await sql.query(
      `select outsyd_sync_notification_device($1,$2,$3,'public-key','auth-key','Lagos','Chrome on Android',$4) as id`,[domain,did,endpoint,enable],
    )).rows[0].id;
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
    const simultaneous = await Promise.allSettled(Array.from({length:5},(_,i)=>bind('test','did:test',`https://fcm.googleapis.com/device-${i}`)));
    assert.equal(simultaneous.filter(result=>result.status==='fulfilled' && result.value).length,4);
    assert.match(simultaneous.find(result=>result.status==='rejected').reason.message,/five devices/);
    assert.equal(await bind('test','did:test',sub.endpoint,'Abuja'),true);
    assert.equal(await bind('live','did:test','https://fcm.googleapis.com/live-device'),true);
    assert.equal(await sync('test','did:other',sub.endpoint),null);
    assert.equal(await sync('live','did:test',sub.endpoint),null);
    assert.equal(await sync('test','did:test',sub.endpoint),sub.id);
    const device = (await sql.query('select device_label,last_seen_at from web_push_subscriptions where id=$1',[sub.id])).rows[0];
    assert.equal(device.device_label,'Chrome on Android');
    assert.ok(device.last_seen_at);
    await sql.query("insert into web_push_deliveries (subscription_id,notice_id) values ($1,'ticket:1')",[sub.id]);
    await assert.rejects(sql.query("insert into web_push_deliveries (subscription_id,notice_id) values ($1,'ticket:1')",[sub.id]),/duplicate key/);
    await sql.query('delete from web_push_subscriptions where id=$1',[sub.id]);
    assert.equal((await sql.query('select * from web_push_deliveries')).rows.length,0);
    assert.equal(await sync('test','did:test',sub.endpoint),null);
    const replacement = await sync('test','did:test','https://fcm.googleapis.com/new-phone',true);
    assert.ok(replacement);
    assert.equal((await sql.query("select count(*)::int as count from web_push_subscriptions where domain='test' and privy_did='did:test'")).rows[0].count,5);
    await assert.rejects(sync('test','did:test',sub.endpoint,true),/five devices/);
    await sql.exec('set role authenticated');
    await assert.rejects(sync('test','did:test',sub.endpoint),/permission denied/);
  } finally { await sql.close(); }
});

test('the scheduled worker reports delivery failures even when the endpoint returns HTTP 200',async t=>{
  const config = new Map([
    ['APP_URL','https://outsyd.example'],['OUTSYD_WEB_PUSH_PUBLIC_KEY','public'],
    ['OUTSYD_WEB_PUSH_PRIVATE_KEY','private'],['OUTSYD_WEB_PUSH_CRON_SECRET','fixture-cron-secret'],
  ]);
  const oldNetlify = globalThis.Netlify;
  globalThis.Netlify = {env:{get:key=>config.get(key)}};
  t.after(()=>{ if (oldNetlify===undefined) delete globalThis.Netlify; else globalThis.Netlify=oldNetlify; });
  let failures = 1;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url.pathname,'/api/push/deliver');
    assert.equal(options.headers.Authorization,'Bearer fixture-cron-secret');
    return Response.json({checked:2,sent:2-failures,failures});
  });
  const context = {deploy:{context:'production'}};
  await assert.rejects(scheduleWebPush(null,context),/failed for 1 of 2 checked subscriptions/);
  failures = 0;
  assert.equal((await scheduleWebPush(null,context)).status,204);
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
  assert.equal(displayed[0].badge,'/pwa/notification-badge.png');
  assert.equal(displayed[0].tag,'ticket:1');
  assert.equal(displayed[0].silent,true);
  await dispatch('notificationclick',{notification:{data:displayed[0].data,close(){}}});
  await dispatch('notificationclick',{notification:{data:{href:'https://other.example'},close(){}}});
  assert.deepEqual(opened,['https://outsyd.example/tickets?ticket=1','https://outsyd.example/notifications']);
});
