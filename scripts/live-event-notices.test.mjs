import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const hook = registerHooks({resolve(specifier,context,next){
  if (context.parentURL?.includes('/lib/') && ['./browser-landing','./catalog','./event-discovery','./ticket-view'].includes(specifier)) {
    return next(new URL(specifier+'.ts',context.parentURL).href,context);
  }
  return next(specifier,context);
}});
const {liveEventNotices} = await import('../lib/live-event-notices.ts');
hook.deregister();

const now = Date.parse('2027-01-02T18:00:00Z');
const event = (id,changes={})=>({
  id,slug:id,title:id,city:'Lagos',venue:'Hall',category:'Music',
  description:'A complete description for the published event.',image_url:'/cover.jpg',featured:true,
  published_at:'2027-01-01T00:00:00Z',starts_at:'2027-01-02T17:00:00Z',ends_at:'2027-01-02T21:00:00Z',
  hasAvailableTickets:true,ticket_types:[{}],...changes,
});
const order = (id,changes={})=>({
  status:'paid',method:'card',tickets:{minted_at:null},ticket_types:{events:{id,slug:id}},...changes,
});

test('live alerts require a featured city match or a current paid ticket',()=>{
  const active = [event('featured'),event('ordinary',{featured:false}),event('depleted',{hasAvailableTickets:false}),
    event('early',{starts_at:'2027-01-02T20:00:00Z'}),event('ended',{ends_at:'2027-01-02T17:30:00Z'}),
    event('preview',{preview_only:true}),event('test',{is_test:true}),event('no-end',{ends_at:null})];
  const upcoming = [event('later',{starts_at:'2027-01-03T17:00:00Z'})];
  const notices = liveEventNotices(active,upcoming,[order('ordinary'),order('featured')],'lagos',true,true,false,now);
  assert.deepEqual(notices.map(({id,title,takeSnap})=>[id,title,takeSnap]),[
    ['live-event:featured','featured is happening live, take a snap',true],
    ['live-event:ordinary','ordinary is happening live, take a snap',true],
  ]);
  assert.deepEqual(liveEventNotices(active,upcoming,[],'Lagos',true,true,false,now).map(({title})=>title),[
    'featured is happening live',
  ]);
  const unqualified = [order('ordinary',{method:'grant'}),order('ordinary',{status:'pending'}),
    order('ordinary',{sent_transfer:{}}),order('ordinary',{transfer_pending:true}),order('ordinary',{tickets:null})];
  assert.deepEqual(liveEventNotices(active,upcoming,unqualified,'Abuja',true,true,false,now),[]);
  assert.deepEqual(liveEventNotices(active,upcoming,[order('ordinary')],'Lagos',false,false,false,now),[]);
  assert.deepEqual(liveEventNotices(active,upcoming,[],'Lagos',true,true,true,now).map(({title})=>title),[
    'test is happening live',
  ]);
});

test('a city alert requires a top-three featured placement at the start time',()=>{
  const lower = event('premium',{featurePriority:1});
  const better = Array.from({length:3},(_,index)=>event('editor-'+index,{
    featurePriority:2,starts_at:'2027-01-03T12:00:00Z',ends_at:'2027-01-03T18:00:00Z',
  }));
  assert.deepEqual(liveEventNotices([lower],better,[],'Lagos',true,true,false,now),[]);
  assert.equal(liveEventNotices([lower],better.slice(0,2),[],'Lagos',true,true,false,now)[0]?.id,'live-event:premium');
});
