import { articlePath } from '../lib/sections.mjs';
import { getCatalog,siteOrigin } from '../lib/server.mjs';

export const dynamic = 'force-dynamic';

export default async function sitemap() {
  if (!siteOrigin) return [];
  const {state,pages} = await getCatalog();
  if (state!=='ready' || !pages.length) return [];
  return [{url:new URL('/',siteOrigin).href},...pages.map(page=>({url:new URL(articlePath(page.slug),siteOrigin).href}))];
}
