import { articleContent,anchor } from './publication.mjs';
import { articlePath } from './sections.mjs';

export function contentService(source,{now=Date.now,registryTtl=30000,articleTtl=300000,mediaHosts=[],linkHosts=[]}={}) {
  let registry;
  let checking;
  const articles = new Map();

  async function catalog() {
    if (!source) return {state:'setup',pages:[]};
    if (registry && registry.until>now()) return {state:'ready',pages:registry.pages};
    checking ??= source.approved().then(pages=>{
      registry = {pages,until:now()+registryTtl};
      const approved = new Set(pages.map(page=>page.id));
      for (const id of articles.keys()) if (!approved.has(id)) articles.delete(id);
      return {state:'ready',pages};
    }).catch(()=>({state:'unavailable',pages:[]})).finally(()=>{checking=undefined;});
    return checking;
  }

  async function article(page,pages) {
    if (!pages.some(item=>item.id===page.id && item.slug===page.slug)) return null;
    const key = page.omitted.join(',');
    let cached = articles.get(page.id);
    if (cached?.key!==key || (!cached?.pending && !(cached?.until>now()))) {
      const entry = {key,pending:source.blocks(page.id,page.omitted)};
      articles.set(page.id,entry);
      try {
        entry.blocks = await entry.pending;
        entry.until = now()+articleTtl;
      } catch (error) {
        if (articles.get(page.id)===entry) articles.delete(page.id);
        throw error;
      } finally { entry.pending=undefined; }
      cached = entry;
    }
    const blocks = cached.pending ? await cached.pending : cached.blocks;
    return blocks ? articleContent(blocks,page,pages,mediaHosts,linkHosts) : null;
  }

  return {catalog,article};
}

function plain(runs) {
  return (runs ?? []).map(run=>run.text).join('');
}

function sectionsFromBlocks(page,blocks) {
  const parts = [{section:'',href:articlePath(page.slug),text:page.description}];
  function visit(items) {
    for (const block of items) {
      if (block.level) {
        parts.push({section:plain(block.runs),href:articlePath(page.slug)+'#'+anchor(block.id),text:''});
      } else {
        const text = [plain(block.runs),plain(block.caption),...(block.cells ?? []).map(plain)].filter(Boolean).join(' ');
        if (text) parts.at(-1).text += ' '+text;
      }
      if (block.children?.length) visit(block.children);
    }
  }
  visit(blocks);
  return parts;
}

export async function searchApproved(service,query) {
  const catalog = await service.catalog();
  if (catalog.state!=='ready') return {state:catalog.state,results:[]};
  const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0,8) ?? [];
  if (!terms.length) return {state:'ready',results:[]};
  const found = [];
  let incomplete = false;
  // Limit simultaneous article loads so a cold search does not monopolize Notion requests.
  for (let index=0;index<catalog.pages.length;index+=4) {
    const batch = catalog.pages.slice(index,index+4);
    await Promise.all(batch.map(async page=>{
      try {
        const article = await service.article(page,catalog.pages);
        if (!article) return;
        for (const part of sectionsFromBlocks(page,article.blocks)) {
          const title = page.title.toLowerCase();
          const section = part.section.toLowerCase();
          const text = part.text.toLowerCase();
          if (!terms.every(term=>title.includes(term) || section.includes(term) || text.includes(term))) continue;
          const score = terms.reduce((total,term)=>total+(section.includes(term) ? 6 : 0)+(title.includes(term) ? 3 : 0)+(text.includes(term) ? 1 : 0),0);
          const start = Math.max(0,text.indexOf(terms.find(term=>text.includes(term)) ?? '')-45);
          const excerpt = part.text.slice(start,start+155).trim();
          found.push({id:page.id,slug:page.slug,title:page.title,category:page.section,heading:part.section,href:part.href,
            excerpt:(start ? '…' : '')+(excerpt || page.description)+(part.text.length>start+155 ? '…' : ''),score});
        }
      } catch { incomplete=true; }
    }));
  }
  const latest = await service.catalog();
  if (latest.state!=='ready') return {state:latest.state,results:[]};
  const approved = new Map(latest.pages.map(page=>[page.slug,page.id]));
  const results = found.filter(result=>approved.get(result.slug)===result.id).sort((a,b)=>b.score-a.score || a.title.localeCompare(b.title))
    .slice(0,12).map(({score: _score,slug: _slug,id: _id,...result})=>result);
  return {state:incomplete ? 'partial' : 'ready',results};
}
