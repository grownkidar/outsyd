import { sections,articlePath } from './sections.mjs';
import { faqAnchor } from './faq-anchors.mjs';
import { hasPrivateContent } from './public-safety.mjs';

const uuid = /^[a-f0-9]{32}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reserved = new Set(['api','assets','favicon','robots','sitemap','_next']);
const policy = /\b(terms|privacy|security|fees?|payouts?|commission)\b/i;
const notionDomain = /(^|\.)(notion\.so|notion\.com|notion\.site)$/i;
const appHosts = new Set(['outsyd.fun','www.outsyd.fun']);
const omittedTypes = new Set(['child_database','link_preview','synced_block','unsupported','breadcrumb','table_of_contents']);

export function notionId(value) {
  const compact = typeof value === 'string' ? value.trim().replaceAll('-','') : '';
  return uuid.test(compact) ? compact.toLowerCase() : '';
}

export function textOf(runs) {
  return Array.isArray(runs) ? runs.map(run=>run.plain_text ?? run.text?.content ?? '').join('') : '';
}

export function publication(rows) {
  const pages = [];
  const pageIds = new Set();
  const slugs = new Set();
  for (const row of rows) {
    if (row.archived || row.in_trash || row.object !== 'page') continue;
    const props = row.properties ?? {};
    if (props.Status?.select?.name !== 'Approved') continue;
    const id = notionId(textOf(props['Page ID']?.rich_text));
    const slug = textOf(props.Slug?.rich_text).trim();
    const title = textOf(props.Name?.title).trim().slice(0,120);
    const description = textOf(props.Description?.rich_text).trim().slice(0,260);
    const section = props.Section?.select?.name;
    const rank = sections.findIndex(item=>item.name===section);
    if (!id || slug.length>64 || !slugPattern.test(slug) || reserved.has(slug) || !title || rank<0
      || hasPrivateContent([slug,title,description].join(' '))) continue;
    if (policy.test(slug+' '+title) && props['Policy reviewed']?.checkbox!==true) continue;
    if (slugs.has(slug) || pageIds.has(id)) throw new Error('AMBIGUOUS_PUBLICATION');
    slugs.add(slug);
    pageIds.add(id);
    pages.push({ id,slug,title,section,rank,order:props.Order?.number ?? 999,
      description,
      omitted:textOf(props['Omit blocks']?.rich_text).split(/[\s,]+/).map(notionId).filter(Boolean) });
  }
  return pages.sort((a,b)=>a.rank-b.rank || a.order-b.order || a.title.localeCompare(b.title));
}

export function publicNavigation(pages) {
  return sections.map(section=>({...section,pages:pages.filter(page=>page.section===section.name)
    .map(({title,slug,description})=>({title,slug,description}))})).filter(section=>section.pages.length);
}

function secureUrl(value) {
  if (typeof value!=='string' || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function anchor(id) {
  return 'section-'+id;
}

function hrefToPage(id,block,pages) {
  const page = pages.find(entry=>entry.id===id);
  return page ? articlePath(page.slug)+(block ? '#'+anchor(block) : '') : null;
}

function publicLink(value,pages,linkHosts) {
  if (/^#[a-f0-9-]{32,36}$/i.test(value ?? '')) {
    const id = notionId(value.slice(1));
    return id ? '#'+anchor(id) : null;
  }
  const relativePage = typeof value==='string' && /^\/[a-f0-9-]{32,36}(?:#[a-f0-9-]{32,36})?$/i.test(value);
  if (relativePage) {
    const [id,block] = value.slice(1).split('#');
    return hrefToPage(notionId(id),notionId(block),pages);
  }
  const localArticle = typeof value==='string' && value.match(/^\/([a-z0-9-]+)(#section-[a-f0-9]{32})?$/i);
  if (localArticle) return pages.some(page=>page.slug===localArticle[1]) ? value : null;
  const url = secureUrl(value);
  if (!url) return null;
  if (notionDomain.test(url.hostname)) {
    const id = notionId(url.pathname.match(/([a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/?$/i)?.[1]);
    return hrefToPage(id,notionId(url.hash.slice(1)),pages);
  }
  if (hasPrivateContent(url.href) || url.search || url.hash) return null;
  if (url.hostname==='docs.outsyd.fun') return url.pathname==='/' || pages.some(page=>articlePath(page.slug)===url.pathname)
    ? url.pathname : null;
  if (appHosts.has(url.hostname)) return /^\/(?:app|events\/[a-z0-9-]+|p\/[a-z0-9_-]+)?$/i.test(url.pathname) ? url.href : null;
  return linkHosts.includes(url.hostname) ? url.href : null;
}

function richText(runs,pages,linkHosts) {
  if (!Array.isArray(runs) || hasPrivateContent(textOf(runs))) return [];
  return runs.flatMap(run=>{
    const text = run.plain_text ?? run.text?.content ?? '';
    const source = run.href ?? run.text?.link?.url;
    let href = source ? publicLink(source,pages,linkHosts) : null;
    if (run.type==='mention') {
      if (run.mention?.type!=='page') return [];
      href = hrefToPage(notionId(run.mention.page?.id),'',pages);
      if (!href) return [];
    } else if (source && !href) return [];
    const {bold,italic,code,strikethrough,underline} = run.annotations ?? {};
    return text ? [{text,href,bold,italic,code,strikethrough,underline}] : [];
  });
}

function publicEmbed(source,hosts) {
  const url = secureUrl(source);
  if (!url || !hosts.includes(url.hostname) || hasPrivateContent(url.href)) return null;
  const video = url.hostname==='youtu.be' ? url.pathname.slice(1) :
    /^(www\.)?youtube\.com$/.test(url.hostname) ? url.searchParams.get('v') : null;
  if (/^[\w-]{11}$/.test(video ?? '')) return 'https://www.youtube-nocookie.com/embed/'+video;
  const vimeo = /^(player\.)?vimeo\.com$/.test(url.hostname) && url.pathname.match(/^\/(?:video\/)?([0-9]+)\/?$/);
  return vimeo ? 'https://player.vimeo.com/video/'+vimeo[1] : null;
}

function publicImage(data,hosts) {
  const value = data[data.type]?.url;
  const guideImage = /^\/guides\/[a-z0-9-]+\.webp$/;
  if (data.type==='external' && guideImage.test(value ?? '')) return value;
  const url = secureUrl(value);
  if (data.type==='external' && url?.origin==='https://docs.outsyd.fun' && !url.search && !url.hash && guideImage.test(url.pathname)) return url.pathname;
  return url && data.type==='external' && hosts.includes(url.hostname) && !url.search && !url.hash
    && !hasPrivateContent(url.href) ? url.href : null;
}

function legacyNavigation(block) {
  if (block.type!=='paragraph') return false;
  const runs = block.paragraph?.rich_text;
  return /^(?:[←→«»]\s*)?(?:previous(?: page)?|next(?: page)?)\s*(?:[←→«»:–—-]|$)/i.test(textOf(runs).trim())
    && runs?.some(run=>run.href || run.text?.link);
}

export function articleContent(rawBlocks,page,pages,mediaHosts=[],linkHosts=[]) {
  const omitted = new Set(page.omitted);
  const headings = [];
  const topLevel = [...rawBlocks];
  while (topLevel.length && legacyNavigation(topLevel.at(-1))) topLevel.pop();
  const headingLevels = [];
  function render(block) {
    const id = notionId(block.id);
    const type = block.type;
    if (!id || omitted.has(id) || block.archived || block.in_trash || omittedTypes.has(type)) return null;
    const data = block[type] ?? {};
    if (type==='child_page' || type==='link_to_page') {
      const target = pages.find(item=>item.id===notionId(type==='child_page' ? block.id : data.page_id));
      return target ? {id,type:'related',title:target.title,href:articlePath(target.slug)} : null;
    }
    if (hasPrivateContent(textOf(data.rich_text))) return null;
    const runs = richText(data.rich_text,pages,linkHosts);
    const content = {id,type,runs};
    if (/^heading_[1-3]$/.test(type)) {
      const title = runs.map(run=>run.text).join('').trim();
      if (!title) return null;
      const notionLevel = Number(type.at(-1));
      while (headingLevels.length && headingLevels.at(-1)>=notionLevel) headingLevels.pop();
      headingLevels.push(notionLevel);
      const level = headingLevels.length+1;
      const alias = faqAnchor(page.slug,title);
      const headingId = alias ?? id;
      headings.push({id:anchor(headingId),title,level});
      return {...content,id:headingId,level,alias:alias && alias!==id ? id : undefined};
    }
    if (type==='image') {
      const src = publicImage(data,mediaHosts);
      return src ? {...content,src,caption:richText(data.caption,pages,linkHosts)} : null;
    }
    if (type==='embed' || type==='video' || type==='bookmark') {
      const source = data.url ?? data.external?.url;
      const src = type==='bookmark' ? null : publicEmbed(source,mediaHosts);
      const href = publicLink(source,pages,linkHosts);
      return src || href ? {...content,src,href,caption:richText(data.caption,pages,linkHosts)} : null;
    }
    if (type==='table_row') return {...content,cells:(data.cells ?? []).map(cell=>richText(cell,pages,linkHosts))};
    if (type==='code') return {...content,code:runs.map(run=>run.text).join(''),language:data.language ?? 'plain text'};
    if (type==='table' || ['paragraph','bulleted_list_item','numbered_list_item','to_do','callout','quote','toggle','column_list','column','divider'].includes(type)) {
      return {...content,headerRow:data.has_column_header,headerColumn:data.has_row_header,checked:data.checked,
        children:(block.children ?? []).map(render).filter(Boolean)};
    }
    return null;
  }
  const blocks = topLevel.map(render).filter(Boolean);
  return {blocks,headings};
}
