import 'server-only';
import { cache } from 'react';
import { notionSource } from './notion.mjs';
import { notionId } from './publication.mjs';
import { contentService } from './content.mjs';
import { bundledSource } from './bundled.mjs';

function webOrigin(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return undefined;
    if (url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return url.origin;
  } catch { /* Settings can be omitted in a local checkout. */ }
}

export const siteOrigin = webOrigin(process.env.OUTSYD_DOCS_URL);
export const appOrigin = webOrigin(process.env.OUTSYD_APP_URL) ?? 'https://outsyd.fun';
const dataSource = notionId(process.env.NOTION_DOCS_DATA_SOURCE_ID);
const token = process.env.NOTION_DOCS_TOKEN?.trim();
const hasNotionConfig = Boolean(token || process.env.NOTION_DOCS_DATA_SOURCE_ID?.trim());
const source = hasNotionConfig ? (token && dataSource ? notionSource({token,dataSource}) : null) : bundledSource;
const mediaHosts = (process.env.OUTSYD_DOCS_MEDIA_HOSTS ?? '').split(',').map(host=>host.trim().toLowerCase()).filter(Boolean);
const linkHosts = (process.env.OUTSYD_DOCS_LINK_HOSTS ?? '').split(',').map(host=>host.trim().toLowerCase()).filter(Boolean);

export const docs = contentService(source,{mediaHosts,linkHosts});
export const getCatalog = cache(docs.catalog);
export const getArticle = cache(async slug=>{
  const catalog = await getCatalog();
  const page = catalog.pages.find(item=>item.slug===slug);
  if (!page) return {state:catalog.state,page:null,pages:catalog.pages};
  try {
    const article = await docs.article(page,catalog.pages);
    const latest = await docs.catalog();
    if (latest.state!=='ready') return {state:latest.state,page:null,pages:[]};
    const approved = latest.pages.find(item=>item.slug===slug && item.id===page.id);
    if (!approved || !article) return {state:'ready',page:null,pages:latest.pages};
    return {state:'ready',page:approved,article:catalog.pages===latest.pages ? article : await docs.article(approved,latest.pages),pages:latest.pages};
  } catch {
    return {state:'unavailable',page:null,pages:catalog.pages};
  }
});
