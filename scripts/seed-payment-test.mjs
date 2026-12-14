import { createClient } from '@supabase/supabase-js';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Set '+name+' in the target environment.');
  return value;
}

async function result(query) {
  const {data,error} = await query;
  if (error) throw error;
  return data;
}

async function seed() {
  const promoter = process.env.OUTSYD_TEST_PROMOTER_DID?.trim();
  if (promoter && !/^did:privy:[a-zA-Z0-9_-]+$/.test(promoter)) throw new Error('Use the promoter account’s Privy user ID.');
  const ethPrice = process.env.OUTSYD_TEST_ETH_WEI?.trim() || null;
  if (ethPrice && !/^[1-9][0-9]{0,29}$/.test(ethPrice)) throw new Error('Set OUTSYD_TEST_ETH_WEI to a positive whole amount in wei.');
  const startsAt = process.env.OUTSYD_TEST_STARTS_AT || '2027-03-06T19:00:00+01:00';
  const start = Date.parse(startsAt);
  if (!Number.isFinite(start) || start <= Date.now()) throw new Error('Set OUTSYD_TEST_STARTS_AT to a future timestamp.');
  const db = createClient(required('SUPABASE_URL'),required('SUPABASE_SECRET_KEY'),{
    auth:{persistSession:false,autoRefreshToken:false},
  });
  const slug = 'outsyd-card-payment-test';
  if (promoter) {
    const profile = await result(db.from('profiles').select('privy_did').eq('privy_did',promoter).maybeSingle());
    if (!profile) throw new Error('The promoter must finish profile setup in this Outsyd environment first.');
  }

  const description = 'Try a ₦50 debit-card checkout with Outsyd. This is a test listing.'
    + (promoter ? ' The first 20 eligible buyers each receive offers for an Outsyd Tee and Cap.' : '');
  await result(db.from('events').upsert({
    slug,title:'Outsyd Card Payment Test',
    description,
    starts_at:new Date(start).toISOString(),ends_at:new Date(start+14400000).toISOString(),
    venue:'Outsyd test venue',city:'Lagos',category:'Music',image_url:'/assets/hero.jpg',featured:true,published:false,
    is_test:true,max_tickets_per_user:4,collections:['top-picks','recommended'],
  },{onConflict:'slug',ignoreDuplicates:true}));
  const event = await result(db.from('events').select('id,starts_at').eq('slug',slug).single());
  if (Date.parse(event.starts_at) <= Date.now()) {
    throw new Error('This test listing has ended. Update its dates in the events table before running the seed.');
  }
  await result(db.from('ticket_types').upsert({
    event_id:event.id,name:'Regular',price_kobo:5000,eth_wei:ethPrice,capacity:60,active:true,
  },{onConflict:'event_id,name',ignoreDuplicates:true}));
  if (promoter) {
    const collectibles = [
      ['Outsyd Tee','/assets/outsyd-tee.webp'],
      ['Outsyd Cap','/assets/outsyd-cap.webp'],
    ];
    await result(db.from('collectible_campaigns').upsert(collectibles.map(([title,image_url])=>({
      event_id:event.id,promoter_did:promoter,title,image_url,quantity:20,
    })),{onConflict:'event_id,title',ignoreDuplicates:true}));
  }
  await result(db.from('events').update({published:true,is_test:true,description}).eq('id',event.id));
  console.log('₦50 test event published at /events/'+slug);
}

seed().catch((error)=>{
  console.error(error.message ?? 'Could not seed the test event.');
  process.exitCode = 1;
});
