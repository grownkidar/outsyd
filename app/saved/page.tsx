import type { Metadata } from 'next';
import { storefrontCatalog } from '@/lib/server/storefront-catalog';
import { SavedPage } from './saved-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title:'Saved events | Outsyd' };

export default async function Page() {
  const {events,unavailable} = await storefrontCatalog();
  return <SavedPage events={events} unavailable={unavailable}/>;
}
