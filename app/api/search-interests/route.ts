import { readJson } from '@/lib/server/request-body';
import { z } from 'zod';
import { searchInterestDays,type SearchInterest } from '@/lib/event-discovery';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { localDb } from '@/lib/server/local-db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,localTestingEnabled } from '@/lib/server/mode';

const input = z.array(z.string().trim().toLowerCase().min(1).max(60)).min(1).max(12);

export function GET(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const since = new Date(Date.now()-searchInterestDays*86400000).toISOString();
    if (localTestingEnabled()) {
      const interests = localDb().prepare(`select category,searched_at from member_event_search_interests
        where privy_did=? and searched_at>=? order by searched_at desc limit 24`).all(did,since);
      return {interests};
    }
    if (!hasHostedDatabase()) return {interests:[]};
    const {data,error} = await db().from('member_event_search_interests').select('category,searched_at')
      .eq('privy_did',did).gte('searched_at',since).order('searched_at',{ascending:false}).limit(24);
    if (error) throw error;
    return {interests:data};
  });
}

export function POST(request:Request) {
  return answer(async()=>{
    const did = await authenticate(request);
    await requireActiveMember(did);
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError('Invalid event categories.',400);
    const searched_at = new Date().toISOString();
    const interests:SearchInterest[] = [...new Set(parsed.data)].map(category=>({category,searched_at}));
    if (localTestingEnabled()) {
      const database = localDb();
      const save = database.prepare(`insert into member_event_search_interests (privy_did,category,searched_at) values (?,?,?)
        on conflict (privy_did,category) do update set searched_at=excluded.searched_at`);
      interests.forEach(item=>save.run(did,item.category,item.searched_at));
    } else if (hasHostedDatabase()) {
      const {error} = await db().from('member_event_search_interests').upsert(interests.map(item=>({...item,privy_did:did})));
      if (error) throw error;
    }
    return {interests};
  });
}
