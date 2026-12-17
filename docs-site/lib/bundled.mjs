import { createHash } from 'node:crypto';
import { attendees } from '../guides/attendees.mjs';
import { promoters } from '../guides/promoters.mjs';
import { ticketing } from '../guides/ticketing.mjs';
import { reference } from '../guides/reference.mjs';
import { faqAnchor } from './faq-anchors.mjs';
import { publication } from './publication.mjs';

export const guides = [...attendees,...promoters,...ticketing,...reference];
const digest = value=>createHash('sha256').update(value).digest('hex').slice(0,32);
const pageId = slug=>digest('outsyd-docs:'+slug);
const text = (plain_text,annotations,href)=>({type:'text',plain_text,annotations,href});

function runs(value) {
  return value.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map(part=>part.startsWith('**')
    ? text(part.slice(2,-2),{bold:true}) : text(part));
}

function compile(guide) {
  let index=0;
  const block=(type,data,children,id)=>({id:id ?? digest(guide.slug+':'+index++),type,[type]:data,children});
  function material(item) {
    if (typeof item==='string') return [block('paragraph',{rich_text:runs(item)})];
    switch(item.type) {
      case 'section': return [block('heading_2',{rich_text:[text(item.title)]},undefined,
        faqAnchor(guide.slug,item.title) ?? digest(guide.slug+':heading:'+item.title)),...item.blocks.flatMap(material)];
      case 'steps':
      case 'list': return item.items.map(value=>block(item.type==='steps' ? 'numbered_list_item' : 'bulleted_list_item',{rich_text:runs(value)}));
      case 'table': return [block('table',{has_column_header:true,has_row_header:true},[item.headers,...item.rows]
        .map(row=>block('table_row',{cells:row.map(runs)})))];
      case 'code': return [block('code',{language:item.language,rich_text:[text(item.text)]})];
      case 'screenshot': return [block('image',{type:'external',external:{url:'/guides/'+item.name+'.webp'},caption:[text(item.caption)]})];
      case 'related': return item.slugs.map(slug=>{
        const target=guides.find(guide=>guide.slug===slug);
        if (!target) throw new Error('Unknown related guide: '+slug);
        return block('paragraph',{rich_text:[text(target.title,undefined,'/'+slug)]});
      });
      default: throw new Error('Unknown public guide block');
    }
  }
  return guide.sections.flatMap(material);
}

const records = new Map(guides.map(guide=>[pageId(guide.slug),compile(guide)]));
const pages = publication(guides.map((guide,index)=>({
  object:'page',
  properties:{
    Name:{title:[text(guide.title)]},Slug:{rich_text:[text(guide.slug)]},'Page ID':{rich_text:[text(pageId(guide.slug))]},
    Section:{select:{name:guide.section}},Description:{rich_text:[text(guide.description)]},Order:{number:index},
    Status:{select:{name:'Approved'}},'Policy reviewed':{checkbox:true},
  },
})));

export const bundledSource = {
  approved:async()=>pages,
  blocks:async id=>records.get(id) ?? null,
};
