import assert from 'node:assert/strict';
import { test } from 'node:test';
import { articleContent,publication,publicNavigation } from '../lib/publication.mjs';
import { contentService,searchApproved } from '../lib/content.mjs';
import { notionSource } from '../lib/notion.mjs';

const id = value=>String(value).padStart(32,'0');
const txt = (plain_text,href)=>({type:'text',plain_text,href});
function row({number,slug,section='Ticketing',status='Approved',reviewed=false,order=2}) {
  return {object:'page',properties:{Name:{title:[txt(slug)]},Status:{select:{name:status}},'Page ID':{rich_text:[txt(id(number))]},
    Slug:{rich_text:[txt(slug)]},Section:{select:{name:section}},Order:{number:order},'Policy reviewed':{checkbox:reviewed}}};
}
const intro = row({number:1,slug:'getting-started',section:'Getting Started'});
const transfers = row({number:2,slug:'transfers'});
const internal = row({number:3,slug:'private-strategy',status:'Internal'});
const draft = row({number:4,slug:'terms-and-conditions',status:'Draft'});
const fees = row({number:5,slug:'fees-and-payouts'});
const docsId = id(700);
function block(number,type,data,children) {
  return {id:id(number),type,[type]:data,children};
}

test('only uniquely approved pages enter navigation and policy pages require review',()=>{
  const pages = publication([transfers,intro,internal,draft,fees]);
  assert.deepEqual(pages.map(page=>page.slug),['getting-started','transfers']);
  assert.deepEqual(publicNavigation(pages).map(group=>group.name),['Getting Started','Ticketing']);
  assert.throws(()=>publication([intro,intro]),/AMBIGUOUS_PUBLICATION/);
  assert.equal(publication([row({number:5,slug:'fees-and-payouts',reviewed:true})]).length,1);
});

test('rendering rewrites approved page links and omits private links, child pages, and legacy footer links',()=>{
  const pages = publication([intro,transfers,internal]);
  const [page] = pages;
  const raw = [
    block(10,'heading_1',{rich_text:[txt('Find a ticket')]}),
    block(11,'heading_3',{rich_text:[txt('Ticket delivery')]}),
    block(12,'paragraph',{rich_text:[txt('Transfers','https://www.notion.so/'+id(2)+'#'+id(11)),
      txt('Private strategy','https://notion.site/'+id(3)),txt('Internal brand guide','https://drive.google.com/file/d/private'),
      txt('Script','javascript:alert(1)')]}),
    block(13,'child_page',{title:'Hidden nested page'}),
    block(14,'bulleted_list_item',{rich_text:[txt('First step')]},[block(15,'bulleted_list_item',{rich_text:[txt('Nested step')]})]),
    block(16,'table',{has_column_header:true},[block(17,'table_row',{cells:[[txt('Tier')],[txt('Price')]]})]),
    block(18,'image',{type:'external',external:{url:'https://assets.example.com/sample.png'},caption:[txt('Ticket picture')]}),
    block(19,'image',{type:'external',external:{url:'https://drive.google.com/example'},caption:[txt('Internal file')]}),
    block(20,'paragraph',{rich_text:[txt('Next: Transfers','https://www.notion.so/'+id(2))]}),
  ];
  const article = articleContent(raw,page,pages,['assets.example.com']);
  assert.deepEqual(article.headings.map(heading=>heading.level),[2,3]);
  assert.equal(article.headings[0].id,'section-'+id(10));
  assert.equal(article.blocks[2].runs[0].href,'/transfers#section-'+id(11));
  assert.equal(article.blocks[3].children[0].runs[0].text,'Nested step');
  assert.equal(article.blocks[4].children[0].cells[0][0].text,'Tier');
  assert.match(article.blocks[5].src,/assets\.example\.com/);
  assert.doesNotMatch(JSON.stringify(article),/Private strategy|Internal brand guide|Hidden nested page|Internal file|Next: Transfers|javascript:/);
});

test('search excludes withdrawn articles and refreshes edited content',async()=>{
  let clock = 0;
  let rows = [intro,transfers,internal];
  let copy = 'Tickets appear after approval.';
  const service = contentService({approved:async()=>publication(rows),blocks:async idValue=>[
    block(30,'heading_1',{rich_text:[txt('Ticket ownership')]}),
    block(31,'paragraph',{rich_text:[txt(idValue===id(1) ? copy : 'Send to another person')]})]},
  {now:()=>clock,registryTtl:5,articleTtl:20});
  assert.equal((await searchApproved(service,'ownership')).results.length,2);
  copy = 'Payment confirmed.';
  rows = [intro,internal];
  clock = 10;
  assert.deepEqual((await searchApproved(service,'ownership')).results.map(result=>result.href),['/getting-started#section-'+id(30)]);
  assert.equal((await searchApproved(service,'approval')).results.length,1);
  clock = 21;
  assert.equal((await searchApproved(service,'approval')).results.length,0);
  assert.equal((await searchApproved(service,'confirmed')).results.length,1);
  assert.equal((await searchApproved(service,'private-strategy')).results.length,0);
});

test('Notion paginates approvals and nested blocks with server-side authentication',async()=>{
  const seen = [];
  const source = notionSource({token:'fixture-server-only',dataSource:docsId,interval:0,request:async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer fixture-server-only');
    assert.equal(options.redirect,'error');
    const path = new URL(url).pathname;
    seen.push(path);
    if (path.endsWith('/query')) {
      const body=JSON.parse(options.body);
      assert.equal(body.filter.select.equals,'Approved');
      return Response.json(body.start_cursor ? {results:[transfers,internal]} : {results:[intro],has_more:true,next_cursor:'next'});
    }
    if (path.includes('/pages/')) return Response.json({object:'page'});
    if (path.includes(id(1))) return Response.json({results:[{...block(6,'toggle',{rich_text:[txt('Details')]}),has_children:true},
      {...block(7,'child_page',{title:'Hidden'}),has_children:true}]});
    return Response.json({results:[block(8,'paragraph',{rich_text:[txt('Nested content')]})]});
  }});
  assert.equal((await source.approved()).length,2);
  const blocks = await source.blocks(id(1));
  assert.equal(blocks[0].children[0].paragraph.rich_text[0].plain_text,'Nested content');
  assert.ok(!seen.some(path=>path.includes(id(7))));
  assert.doesNotMatch(JSON.stringify(blocks),/fixture-server-only/);
});

test('missing or invalid credentials and an expired approval cache fail closed',async()=>{
  assert.deepEqual(await contentService(null).catalog(),{state:'setup',pages:[]});
  const bad = notionSource({token:'invalid-test-credential',dataSource:docsId,interval:0,request:async()=>new Response(null,{status:401})});
  assert.deepEqual(await contentService(bad).catalog(),{state:'unavailable',pages:[]});
  let clock = 0;
  const service = contentService({approved:async()=>{
    if (clock>0) throw new Error('upstream unavailable');
    return publication([intro]);
  }},{now:()=>clock,registryTtl:10});
  assert.equal((await service.catalog()).pages.length,1);
  clock = 11;
  assert.deepEqual(await searchApproved(service,'anything'),{state:'unavailable',results:[]});
});
