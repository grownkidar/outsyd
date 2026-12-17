import { searchApproved } from '../../../lib/content.mjs';
import { docs } from '../../../lib/server.mjs';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const query = new URL(request.url).searchParams.get('q')?.trim().slice(0,100) ?? '';
  const result = query.length>=2 ? await searchApproved(docs,query) : {state:'ready',results:[]};
  return Response.json(result,{status:result.state==='unavailable' ? 503 : 200,
    headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
}
