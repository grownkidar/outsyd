import { notionId,publication } from './publication.mjs';

const notionVersion = '2025-09-03';
const readableContainers = new Set(['paragraph','bulleted_list_item','numbered_list_item','to_do','callout','quote','toggle','table','column_list','column']);
const wait = milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));

export function notionSource({token,dataSource,request=fetch,interval=420}) {
  let queue = Promise.resolve();
  let lastStart = 0;

  async function call(path,body) {
    const scheduled = queue.then(async()=>{
      await wait(Math.max(0,lastStart+interval-Date.now()));
      lastStart = Date.now();
    });
    queue = scheduled.catch(()=>{});
    await scheduled;
    const requestOptions = {
      method:body ? 'POST' : 'GET',
      headers:{Authorization:'Bearer '+token,'Notion-Version':notionVersion,'Content-Type':'application/json'},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000),
      ...(body && {body:JSON.stringify(body)}),
    };
    let response = await request('https://api.notion.com/v1'+path,requestOptions);
    if (response.status===429) {
      const retryIn = Math.max(1,Number(response.headers.get('Retry-After')) || 1);
      if (retryIn<=3) {
        lastStart = Math.max(lastStart,Date.now()+retryIn*1000);
        await wait(retryIn*1000);
        response = await request('https://api.notion.com/v1'+path,{...requestOptions,signal:AbortSignal.timeout(7000)});
      }
    }
    if (response.status===404) return null;
    if (!response.ok) throw new Error('NOTION_UNAVAILABLE');
    return response.json();
  }

  async function pages(load,maxPages=10) {
    const all = [];
    let cursor;
    for (let index=0;index<maxPages;index++) {
      const result = await load(cursor);
      if (!Array.isArray(result?.results)) throw new Error('NOTION_UNAVAILABLE');
      all.push(...result.results);
      if (!result.has_more) return all;
      if (typeof result.next_cursor !== 'string' || result.next_cursor===cursor) break;
      cursor = result.next_cursor;
    }
    throw new Error('NOTION_PAGINATION_LIMIT');
  }

  async function approved() {
    const rows = await pages(cursor=>call('/data_sources/'+dataSource+'/query',{
      filter:{property:'Status',select:{equals:'Approved'}},page_size:100,start_cursor:cursor,
    }));
    return publication(rows);
  }

  async function blocks(id,omitted=[]) {
    const original = await call('/pages/'+id);
    if (!original || original.archived || original.in_trash || original.object!=='page') return null;
    let remaining = 1200;
    async function children(parent,depth) {
      const blocks = await pages(cursor=>call('/blocks/'+parent+'/children?'+new URLSearchParams({
        page_size:'100',...(cursor && {start_cursor:cursor}),
      })),12);
      remaining -= blocks.length;
      if (remaining<0 || depth>12) throw new Error('NOTION_BLOCK_LIMIT');
      for (const block of blocks) {
        const childId = notionId(block.id);
        if (childId && block.has_children && !omitted.includes(childId) && !block.archived && !block.in_trash && readableContainers.has(block.type)) {
          block.children = await children(childId,depth+1);
        }
      }
      return blocks;
    }
    return children(id,0);
  }
  return {approved,blocks};
}
