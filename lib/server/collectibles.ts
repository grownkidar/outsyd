import 'server-only';
import { randomUUID } from 'node:crypto';
import type { CollectibleOffer,Shipment } from '@/lib/activity';
import { testCollectibles,testEvent } from '@/lib/test-event';
import { db, RequestError } from './db';
import { localDb } from './local-db';
import { hasHostedDatabase,localTestingEnabled,paystackTestMode } from './mode';
import { getProfile } from './profiles';

const buyerFields = 'id,order_id,item_name,event_title,status,offered_at,responded_at';
const promoterFields = 'id,item_name,event_title,shipping_name,shipping_address,shipping_city,responded_at';
type Response = 'accepted' | 'rejected';
type OfferRow = Omit<CollectibleOffer,'image_url'>;

function syncLocalOffers(did:string) {
  const database = localDb();
  const ticket = database.prepare(`with ranked as (
      select id,privy_did,minted_at,row_number() over (
        partition by privy_did order by minted_at,id
      ) as rn from test_tickets where minted_at is not null
    ), first_buyers as (
      select id,privy_did,minted_at from ranked where rn=1 order by minted_at,id limit 20
    )
    select id,minted_at from first_buyers where privy_did=?`).get(did) as {id:string;minted_at:string} | undefined;
  if (!ticket) return;
  const insert = database.prepare(`insert or ignore into test_collectible_offers
    (id,order_id,privy_did,item_name,event_title,offered_at) values (?,?,?,?,?,?)`);
  for (const {name} of testCollectibles) insert.run(randomUUID(),ticket.id,did,name,testEvent.title,ticket.minted_at);
}

export async function memberCollectibles(did:string):Promise<CollectibleOffer[]> {
  if (localTestingEnabled()) {
    syncLocalOffers(did);
    const offers = localDb().prepare('select '+buyerFields+' from test_collectible_offers where privy_did=? order by offered_at desc,item_name').all(did) as OfferRow[];
    return offers.map((offer)=>({
      ...offer,image_url:testCollectibles.find((item)=>item.name === offer.item_name)?.image_url ?? null,
    }));
  }
  if (!hasHostedDatabase()) return [];
  const {data,error} = await db().from('collectible_offers').select(`${buyerFields},collectible_campaigns!inner(image_url,events!inner())`)
    .eq('privy_did',did).eq('collectible_campaigns.events.is_test',paystackTestMode()).order('offered_at',{ascending:false})
    .overrideTypes<Array<OfferRow & {collectible_campaigns:{image_url:string|null}|null}>,{merge:false}>();
  if (error) throw error;
  return data.map(({collectible_campaigns,...offer})=>({...offer,image_url:collectible_campaigns?.image_url ?? null}));
}

export async function respondCollectible(did:string,id:string,status:Response) {
  if (localTestingEnabled()) {
    const database = localDb();
    const offer = database.prepare('select status from test_collectible_offers where id=? and privy_did=?').get(id,did) as {status:string} | undefined;
    if (!offer) throw new RequestError('This collectible offer was not found.',404);
    if (offer.status !== 'pending') return offer.status;
    const profile = status === 'accepted' ? await getProfile(did) : null;
    if (status === 'accepted' && (!profile?.fullName || !profile.address)) {
      throw new RequestError('Add your name and delivery address in Profile before accepting.',409);
    }
    const changed = database.prepare(`update test_collectible_offers set status=?,responded_at=?,shipping_name=?,
      shipping_address=?,shipping_city=? where id=? and privy_did=? and status='pending' returning status`)
      .get(status,new Date().toISOString(),profile?.fullName ?? null,profile?.address ?? null,profile?.city || null,id,did);
    if (changed) return changed.status;
    return database.prepare('select status from test_collectible_offers where id=? and privy_did=?').get(id,did)?.status;
  }
  if (!hasHostedDatabase()) throw new RequestError('Collectibles are unavailable.',503);
  const database = db();
  const match = await database.from('collectible_offers').select('id,collectible_campaigns!inner(events!inner())')
    .eq('id',id).eq('privy_did',did).eq('collectible_campaigns.events.is_test',paystackTestMode()).maybeSingle();
  if (match.error) throw match.error;
  if (!match.data) throw new RequestError('This collectible offer was not found.',404);
  const {data,error} = await database.rpc('outsyd_respond_collectible',{p_id:id,p_did:did,p_status:status});
  if (error?.code === 'P0001') throw new RequestError(error.message,409);
  if (error) throw error;
  if (!data) throw new RequestError('This collectible offer was not found.',404);
  return data as string;
}

export async function canFulfillCollectibles(did:string) {
  if (localTestingEnabled()) return process.env.OUTSYD_LOCAL_PROMOTER_DID === did;
  if (!hasHostedDatabase()) return false;
  const {data,error} = await db().from('collectible_campaigns').select('id,events!inner()')
    .eq('promoter_did',did).eq('events.is_test',paystackTestMode()).limit(1);
  if (error) throw error;
  return Boolean(data.length);
}

export async function promoterShipments(did:string):Promise<Shipment[]> {
  if (localTestingEnabled()) {
    if (!await canFulfillCollectibles(did)) throw new RequestError('No collectible campaigns are assigned to your account.',403);
    return localDb().prepare("select "+promoterFields+" from test_collectible_offers where status='accepted' order by responded_at desc").all() as Shipment[];
  }
  if (!hasHostedDatabase()) throw new RequestError('Fulfillment is unavailable.',503);
  if (!await canFulfillCollectibles(did)) throw new RequestError('No collectible campaigns are assigned to your account.',403);
  const {data,error} = await db().from('collectible_offers')
    .select(`${promoterFields},collectible_campaigns!inner(promoter_did,events!inner())`)
    .eq('collectible_campaigns.promoter_did',did).eq('collectible_campaigns.events.is_test',paystackTestMode())
    .eq('status','accepted').order('responded_at',{ascending:false})
    .overrideTypes<Array<Shipment & {collectible_campaigns:{promoter_did:string}}>,{merge:false}>();
  if (error) throw error;
  return data.map(({collectible_campaigns,...shipment}) => shipment);
}
