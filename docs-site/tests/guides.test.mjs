import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundledSource,guides } from '../lib/bundled.mjs';
import { contentService,searchApproved } from '../lib/content.mjs';
import { faqAnchor } from '../lib/faq-anchors.mjs';
import { articleContent,publication } from '../lib/publication.mjs';
import { hasPrivateContent } from '../lib/public-safety.mjs';

test('every shipped guide has substantive sections and public cross-links',async()=>{
  const service = contentService(bundledSource);
  const {pages} = await service.catalog();
  assert.equal(pages.length,guides.length);
  for (const page of pages) {
    const article = await service.article(page,pages);
    assert.ok(article.headings.length>=3,page.slug);
    const raw = JSON.stringify(await bundledSource.blocks(page.id));
    assert.ok(raw.replace(/"[^"]+?":/g,'').split(/\s+/).length>=140,page.slug);
    assert.equal(hasPrivateContent(raw),false,page.slug);
    assert.doesNotMatch(raw,/Local design preview|sample articles|notion\.site/i);
    for (const section of article.headings) {
      const expected = faqAnchor(page.slug,section.title);
      if (expected) assert.equal(section.id,'section-'+expected);
    }
  }
  assert.ok(pages.some(page=>page.slug==='image-size-guidelines'));
  assert.equal(pages.some(page=>page.slug==='terms-and-conditions' || page.slug==='fees-and-payouts'),false);
  const results = await searchApproved(service,'1440 840');
  assert.ok(results.results.some(result=>result.href.startsWith('/image-size-guidelines#section-')));
});

test('a published Notion heading preserves the existing FAQ destination when imported',async()=>{
  const pages = await bundledSource.approved();
  const page = pages.find(page=>page.slug==='event-entry');
  const original = 'e'.repeat(32);
  const article = articleContent([{id:original,type:'heading_2',heading_2:{rich_text:[{plain_text:'Use your ticket at the door'}]}}],page,pages);
  assert.equal(article.headings[0].id,'section-'+faqAnchor('event-entry','Use your ticket at the door'));
  assert.equal(article.blocks[0].alias,original);
});

test('the publication boundary drops private links, signed media, and obvious secrets before search',async()=>{
  const pages = await bundledSource.approved();
  const page = pages.find(page=>page.slug==='getting-started');
  const rich = (plain_text,href)=>({plain_text,href});
  const paragraph = (n,...rich_text)=>({id:String(n).padStart(32,'0'),type:'paragraph',paragraph:{rich_text}});
  const image = (n,data)=>({id:String(n).padStart(32,'0'),type:'image',image:data});
  const fixtureCredential = 'sk_test_'+'a'.repeat(28);
  const blocks = [
    paragraph(1,rich('Compromised example '+fixtureCredential)),
    paragraph(2,rich('Public guidance.'),rich('Private handoff','https://editorial.example.org/internal-notes')),
    paragraph(3,rich('Customer data https://drive.google.com/file/d/review-only')),
    paragraph(4,rich('Approved link','https://help.example.org/article')),
    paragraph(5,rich('Private route','https://outsyd.fun/admin/example')),
    image(6,{type:'file',file:{url:'https://files.example.org/image?token=test-only'}}),
    image(7,{type:'external',external:{url:'https://files.example.org/merch.webp'}}),
    paragraph(8,rich('Public link','/event-entry')),
  ];
  const source = {approved:async()=>pages,blocks:async()=>blocks};
  const service = contentService(source,{mediaHosts:['files.example.org'],linkHosts:['help.example.org']});
  const rendered = JSON.stringify(await service.article(page,pages));
  assert.match(rendered,/help\.example\.org\/article|files\.example\.org\/merch\.webp/);
  assert.match(rendered,/"href":"\/event-entry"/);
  assert.doesNotMatch(rendered,/Compromised example|Private handoff|Customer data|token=test-only|Private route/);
  assert.equal((await searchApproved(service,'Compromised example')).results.length,0);

  const title = {title:[rich('Leaked '+fixtureCredential)]};
  const row = {object:'page',properties:{Name:title,Slug:{rich_text:[rich('test-guide')]},
    'Page ID':{rich_text:[rich('e'.repeat(32))]},Status:{select:{name:'Approved'}},Section:{select:{name:'Ticketing'}}}};
  assert.equal(publication([row]).length,0);
});
