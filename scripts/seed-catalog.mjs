import { createClient } from '@supabase/supabase-js';

const {SUPABASE_URL,SUPABASE_SECRET_KEY} = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error('Connect the Supabase project before seeding.');
const db = createClient(SUPABASE_URL,SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});

const groups = [
  {
    key:'detty-december',category:'Music',image:'hero.jpg',price:12000,hour:19,
    events:[
      ['Island December Sessions','A sunset rehearsal for the December live-music circuit.'],
      ['Abuja December Social','A December hangout built around acoustic sets and board games.'],
      ['Uyo Festive Courtyard','A courtyard session with local music and festive food.'],
      ['PH December Afterglow','A waterfront evening of percussion and DJ sets.'],
      ['Homecoming on the Mainland','Afrobeats, highlife and a dance floor for the holiday crowd.'],
      ['December Vinyl Room','A listening-room evening for collecting and swapping records.'],
      ['Calabar Road Sessions','A warm-up night for holiday dance crews and selectors.'],
      ['Last Dance of December','A late December playlist led by local DJs.'],
    ],
  },
  {
    key:'top-picks',category:'Culture',image:'culture.jpg',price:9000,hour:17,
    events:[
      ['Gallery Walk at Dusk','A guided walk through contemporary photography and portraiture.'],
      ['The Clay Table','An introduction to hand-building clay pieces in a group.'],
      ['Street Portrait Club','A walking workshop for making portraits with available light.'],
      ['Riverside Makers Market','Small makers, design stalls and a short talk on local craft.'],
      ['Open-Air Short Films','An outdoor programme of short films followed by a discussion.'],
      ['Designers at the Table','An afternoon for sharing work and gathering feedback.'],
      ['Objects and Stories','A small exhibition built around the stories behind everyday objects.'],
      ['Independent Print Fair','Zines, prints and conversations with independent illustrators.'],
    ],
  },
  {
    key:'popular',category:'Music',image:'music.jpg',price:10000,hour:18,
    events:[
      ['Mainland Live Room','A band-led evening with space to sit, listen or dance.'],
      ['The Rooftop Listening Club','A rooftop listening session with records selected by attendees.'],
      ['Uyo Highlife Social','A highlife set followed by an open dance floor.'],
      ['Riverside Open Mic','Short sets by local singers and spoken-word performers.'],
      ['Alté in the Courtyard','An outdoor set mixing alté, soul and Afrobeats.'],
      ['Sunday Jazz Circle','A relaxed jazz session with room for guest improvisation.'],
      ['New Voices Uyo','A listening evening for early-career artists and producers.'],
      ['PH Live and Unplugged','An acoustic set with local songwriters and conversation.'],
    ],
  },
  {
    key:'rave',category:'Nightlife',image:'nightlife.jpg',price:13000,hour:22,
    events:[
      ['Basement Frequency','A late-night programme for house and electronic music.'],
      ['Capital After Hours','A low-lit dance floor with guest selectors.'],
      ['Uyo Bass Room','A night for bass music, log drums and amapiano.'],
      ['Harbour Sound System','A stacked session for fans of club music and sound systems.'],
      ['Warehouse Relay','Back-to-back DJ sets that move from house into techno.'],
      ['Midnight in Wuse','A small club session with rotating house DJs.'],
      ['Neon Courtyard','An open-air dance night with electronic and Afro-house sets.'],
      ['Port City Pulse','A club evening built around percussion-heavy dance records.'],
    ],
  },
  {
    key:'recommended',category:'Culture',image:'culture.jpg',price:6500,hour:15,
    events:[
      ['Sunday at the Zine Library','Browse independent publications and build a page of your own.'],
      ['Coffee and Camera Roll','A casual photo-share for people getting started with photography.'],
      ['Uyo Film Notes','Watch a short programme and compare notes over refreshments.'],
      ['Garden Sketch Club','A group sketch session with time to share work at the end.'],
      ['The Listening Table','Bring one favourite record and tell the group why it matters.'],
      ['The Book Swap Social','Swap a book and meet other readers over coffee.'],
      ['Sunday Food Stories','An afternoon of food writing and conversations about local dishes.'],
      ['After the Gallery','An informal conversation about a small selection of contemporary work.'],
    ],
  },
  {
    key:'tech-junkie',category:'Tech',image:'tech.jpg',price:8000,hour:12,
    events:[
      ['Lagos Builders Breakfast','A demo morning for people building local products and tools.'],
      ['Abuja Product Lab','A working session on testing prototypes with real customers.'],
      ['Uyo Design Systems Club','Bring a product pattern to compare with other designers.'],
      ['Port Harcourt Dev Room','Short technical demos and collaborative debugging.'],
      ['Wallets and Web Apps','An introduction to adding wallet sign-in to a web app.'],
      ['Data on the Weekend','A hands-on session turning clean data into readable charts.'],
      ['Uyo Indie Demo Day','Small teams share what they built and what they learned.'],
      ['PH Open Source Social','Meet maintainers and find beginner-friendly issues to contribute to.'],
    ],
  },
  {
    key:'workout',category:'Fitness',image:'workout.jpg',price:4500,hour:8,
    events:[
      ['Lagos Sunrise Run Club','An easy-paced group run with a short cooldown.'],
      ['Abuja Mobility Morning','A guided session on mobility and relaxed stretching.'],
      ['Uyo Park Circuit','A beginner-friendly group bodyweight session outdoors.'],
      ['PH Saturday Recovery','An easy movement session focused on a gentle recovery pace.'],
      ['Mainland Strength Social','A small-group introduction to basic strength movements.'],
      ['The Capital Walk Club','A morning walk with a coffee stop afterwards.'],
      ['Uyo Yoga on the Lawn','A low-intensity yoga session on the lawn.'],
      ['Harbour Interval Club','A guided running session with easy and steady interval options.'],
    ],
  },
];

const hour = 3600000;
const day = 24*hour;
const now = new Date();
const localDate = new Date(now.getTime()+hour);
const base = Date.UTC(localDate.getUTCFullYear(),localDate.getUTCMonth(),localDate.getUTCDate());
const cities = ['Lagos','Abuja','Uyo','Port Harcourt'];
const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const time = (days,hours) => new Date(base+days*day+(hours-1)*hour);
function december(index) {
  let year = localDate.getUTCFullYear();
  const date = Date.UTC(year,11,18+index,17);
  if (date >= now.getTime()+day) return new Date(date);
  return new Date(Date.UTC(year+1,11,18+index,17));
}
function listing({slug,title,description,city,category,image,start,collection,price,featured=false}) {
  return {
    event:{
      slug:slug ?? slugOf(title),title,description:description+' This is an Outsyd test listing.',
      starts_at:start.toISOString(),ends_at:new Date(start.getTime()+3*hour).toISOString(),
      venue:'Outsyd test venue',city,category,image_url:'/assets/'+image,
      featured,is_test:true,collections:collection,published:false,
    },
    price,
  };
}

const listings = groups.flatMap((group,groupIndex)=>group.events.map(([title,description],index)=>listing({
  title,description,city:cities[index%cities.length],category:group.category,image:group.image,
  start:group.key==='detty-december' ? december(index) : time(4+groupIndex+(index*3),group.hour),
  collection:[group.key],price:group.price,featured:index < 4 && ['detty-december','top-picks','popular'].includes(group.key),
})));

const restored = [
  ['lagos-after-dark','Lagos After Dark','Nightlife','Lagos','hero.jpg',20000,'rave'],
  ['the-good-vibes-fest','The Good Vibes Fest','Music','Lagos','music.jpg',15000,'popular'],
  ['art-after-hours','Art After Hours','Culture','Lagos','culture.jpg',10000,'recommended'],
  ['the-friday-social','The Friday Social','Nightlife','Abuja','nightlife.jpg',12000,'rave'],
  ['outsyd-test-night','Outsyd Test Night','Music','Lagos','hero.jpg',50,'top-picks'],
];
for (const [slug,title,category,city,image,price,collection] of restored) {
  listings.push(listing({slug,title,city,category,image,price,collection:[collection],start:time(18,19),
    description:'A returning listing from the original Outsyd preview.'}));
}

function tiers(listing,id) {
  const regular = {event_id:id,name:'Regular',price_kobo:listing.price*100,capacity:60};
  if (listing.event.category !== 'Nightlife') return [regular];
  return [regular,
    {...regular,name:'VIP',price_kobo:Math.round(listing.price*1.5)*100,capacity:24},
    {...regular,name:'VVIP',price_kobo:listing.price*2*100,capacity:12},
    {...regular,name:'Table',price_kobo:listing.price*4*100,capacity:8},
  ];
}
async function result(promise,step) {
  const {data,error} = await promise;
  if (error) throw new Error(step+' failed ('+(error.code || 'request error')+').');
  return data;
}

const eventSlugs = listings.map(({event})=>event.slug);
const prior = await result(db.from('events').select('slug,is_test').in('slug',eventSlugs),'Check catalog collisions');
if (prior.some((event)=>!event.is_test)) throw new Error('A test slug matches a live event. Resolve the slug before seeding.');
await result(db.from('events').upsert(listings.map(({event})=>event),{onConflict:'slug',ignoreDuplicates:true}),'Save catalog');
const events = await result(db.from('events').select('id,slug').eq('is_test',true).in('slug',eventSlugs),'Read seeded events');
const ids = new Map(events.map((event)=>[event.slug,event.id]));
if (ids.size !== listings.length) throw new Error('The project did not return all seeded events.');
const admission = listings.flatMap((listing)=>tiers(listing,ids.get(listing.event.slug)));
await result(db.from('ticket_types').upsert(admission,{onConflict:'event_id,name',ignoreDuplicates:true}),'Save ticket tiers');
await result(db.from('events').update({published:true}).eq('is_test',true).eq('published',false).in('slug',eventSlugs),'Publish test catalog');
console.log(JSON.stringify({newCuratedListings:56,restoredPreviewListings:restored.length,ticketTiers:admission.length}));
