import { readJson } from '@/lib/server/request-body';
import { revalidateTag } from 'next/cache';
import { z } from 'zod';
import { featureProblems } from '@/lib/event-discovery';
import { authenticate } from '@/lib/server/auth';
import { answer,db,RequestError } from '@/lib/server/db';
import { requireActiveMember } from '@/lib/server/member-settings';
import { hasHostedDatabase,paystackTestMode } from '@/lib/server/mode';
import { requireOrganizerAdmin } from '@/lib/server/promoter-registration';
import { localCatalogPreview,storefrontCatalog,storefrontCatalogTag } from '@/lib/server/storefront-catalog';

async function catalogue(request:Request) {
  const did = await authenticate(request);
  requireOrganizerAdmin(did);
  await requireActiveMember(did);
  if (!hasHostedDatabase()) throw new RequestError('The hosted event catalogue is unavailable.',503);
  return storefrontCatalog();
}

export function GET(request:Request) {
  return answer(async()=>{
    const catalog = await catalogue(request);
    if (catalog.unavailable) throw new RequestError('Events are temporarily unavailable.',503);
    return {events:catalog.events,allowTest:catalog.allowTestFeatured,test:paystackTestMode(),localPreview:localCatalogPreview()};
  });
}

const change = z.object({id:z.uuid(),featured:z.boolean()});

export function PATCH(request:Request) {
  return answer(async()=>{
    const catalog = await catalogue(request);
    const input = change.safeParse(await readJson(request));
    if (!input.success) throw new RequestError('Choose a valid event.',400);
    const {id,featured} = input.data;
    const event = catalog.events.find(item=>item.id===id);
    if (!event) throw new RequestError('This event is unavailable for featured placement.',404);
    if (!localCatalogPreview() && Boolean(event.is_test)!==paystackTestMode()) throw new RequestError('This event belongs to a different environment.',409);
    if (featured) {
      if (event.hasAvailableTickets===undefined) throw new RequestError('Ticket availability could not be checked. Try again shortly.',503);
      const problems = featureProblems(event,catalog.allowTestFeatured);
      if (problems.length) throw new RequestError(problems.join('. ')+'.',409);
    }
    const {data,error} = await db().from('events').update({featured}).eq('id',id).eq('published',true)
      .eq('is_test',Boolean(event.is_test)).select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw new RequestError('This event belongs to a different environment.',409);
    revalidateTag(storefrontCatalogTag,{expire:0});
    return {featured};
  });
}
