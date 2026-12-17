import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bundledSource } from '../lib/bundled.mjs';
import { articleContent } from '../lib/publication.mjs';

const target = resolve(process.argv[2] ?? 'notion-import');
const pages = await bundledSource.approved();
const escape = value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

function prose(runs=[]) {
  return runs.map(({text,bold,href})=>{
    const escaped = escape(text);
    const copy = bold ? '<strong>'+escaped+'</strong>' : escaped;
    return href ? '<a href="'+escape(new URL(href,'https://docs.outsyd.fun').href)+'">'+copy+'</a>' : copy;
  }).join('');
}

function render(blocks) {
  const html = [];
  for (let index=0;index<blocks.length;index++) {
    const item = blocks[index];
    if (item.level) {
      html.push('<h'+item.level+'>'+prose(item.runs)+'</h'+item.level+'>');
    } else if (item.type==='table') {
      html.push('<table>'+item.children.map((row,position)=>'<tr>'+row.cells.map(cell=>{
        const tag = position===0 ? 'th' : 'td';
        return '<'+tag+'>'+prose(cell)+'</'+tag+'>';
      }).join('')+'</tr>').join('')+'</table>');
    } else if (item.type==='bulleted_list_item' || item.type==='numbered_list_item') {
      const tag = item.type==='numbered_list_item' ? 'ol' : 'ul';
      const items = [item];
      while (blocks[index+1]?.type===item.type) items.push(blocks[++index]);
      html.push('<'+tag+'>'+items.map(row=>'<li>'+prose(row.runs)+'</li>').join('')+'</'+tag+'>');
    } else if (item.type==='code') {
      html.push('<pre><code class="language-'+escape(item.language)+'">'+escape(item.code)+'</code></pre>');
    } else if (item.type==='image') {
      html.push('<figure><img src="'+escape(new URL(item.src,'https://docs.outsyd.fun').href)+'" alt="'+
        escape(item.caption.map(run=>run.text).join(''))+'"><figcaption>'+prose(item.caption)+'</figcaption></figure>');
    } else {
      html.push('<p>'+prose(item.runs)+'</p>');
    }
  }
  return html.join('\n');
}

await mkdir(target,{recursive:true});
await Promise.all(pages.map(async page=>{
  const {blocks} = articleContent(await bundledSource.blocks(page.id),page,pages);
  const content = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>'+escape(page.title)+
    '</title></head><body><p>'+escape(page.description)+'</p>\n'+render(blocks)+'</body></html>\n';
  await writeFile(resolve(target,page.slug+'.html'),content);
}));
console.log('Exported '+pages.length+' public guides for Notion.');
