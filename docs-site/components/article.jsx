import Link from 'next/link';
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronRight, Info } from 'lucide-react';
import { anchor } from '../lib/publication.mjs';
import { articlePath } from '../lib/sections.mjs';
import { highlight } from '../lib/highlight.mjs';
import { ArticleContents, CopyButton } from './article-controls.jsx';
import { Wordmark } from './wordmark.jsx';

function ArticleLink({href,children}) {
  if (href.startsWith('/')) return <Link href={href} prefetch={false}>{children}</Link>;
  return <a href={href}>{children}</a>;
}

function RichText({runs,links=true}) {
  return runs.map((run,index)=>{
    let content = run.text;
    if (run.code) content=<code>{content}</code>;
    if (run.bold) content=<strong>{content}</strong>;
    if (run.italic) content=<em>{content}</em>;
    if (run.strikethrough) content=<s>{content}</s>;
    if (run.underline) content=<u>{content}</u>;
    return links && run.href ? <ArticleLink href={run.href} key={index}>{content}</ArticleLink> : <span key={index}>{content}</span>;
  });
}

function Blocks({blocks=[]}) {
  const elements = [];
  for (let index=0;index<blocks.length;index++) {
    const block = blocks[index];
    if (['bulleted_list_item','numbered_list_item','to_do'].includes(block.type)) {
      const Tag = block.type==='numbered_list_item' ? 'ol' : 'ul';
      const items = [block];
      while (blocks[index+1]?.type===block.type) items.push(blocks[++index]);
      elements.push(<Tag key={block.id} className={block.type==='to_do' ? 'checklist' : undefined}>
        {items.map(item=><li key={item.id} id={anchor(item.id)}>{item.type==='to_do' && <input type="checkbox" checked={Boolean(item.checked)} disabled aria-label="Task status"/>}
          <RichText runs={item.runs}/><Blocks blocks={item.children}/></li>)}
      </Tag>);
    } else {
      elements.push(<Block key={block.id} block={block}/>);
    }
  }
  return elements;
}

function Table({block}) {
  const rows = block.children.filter(row=>row.type==='table_row');
  const header = block.headerRow ? rows[0] : null;
  if (!rows.length) return null;
  return <div id={anchor(block.id)} className="doc-table" tabIndex={0} role="region" aria-label="Scrollable table">
    <table>
      {header && <thead><tr>{header.cells.map((cell,index)=><th key={index} scope="col"><RichText runs={cell}/></th>)}</tr></thead>}
      <tbody>{rows.slice(header ? 1 : 0).map(row=><tr key={row.id}>{row.cells.map((cell,index)=>block.headerColumn && index===0
        ? <th key={index} scope="row"><RichText runs={cell}/></th> : <td key={index}><RichText runs={cell}/></td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function Block({block}) {
  const id = anchor(block.id);
  const content = <RichText runs={block.runs ?? []}/>;
  const nested = block.children?.length ? <Blocks blocks={block.children}/> : null;
  if (block.level) {
    const Tag = 'h'+block.level;
    return <div className="article-heading">
      {block.alias && <span className="heading-alias" id={anchor(block.alias)} aria-hidden="true"/>}
      <Tag id={id}><a href={'#'+id}><RichText runs={block.runs} links={false}/></a></Tag><CopyButton value={id} section/>
    </div>;
  }
  switch (block.type) {
    case 'paragraph': return <>{block.runs.length>0 && <p id={id}>{content}</p>}{nested}</>;
    case 'divider': return <hr id={id}/>;
    case 'callout': return <aside id={id} className="doc-callout"><Info size={19} aria-hidden="true"/><div>{content}{nested}</div></aside>;
    case 'quote': return <blockquote id={id}>{content}{nested}</blockquote>;
    case 'toggle': return <details id={id} className="article-toggle"><summary>{content}</summary>{nested}</details>;
    case 'column_list': return <div id={id} className="article-columns">{nested}</div>;
    case 'column': return <div id={id}>{nested}</div>;
    case 'table': return <Table block={block}/>;
    case 'image': return <figure id={id}><img src={block.src} alt={block.caption.map(run=>run.text).join('')} loading="lazy" referrerPolicy="no-referrer"/>
      {!!block.caption.length && <figcaption><RichText runs={block.caption}/></figcaption>}</figure>;
    case 'code': return <div id={id} className="doc-code"><div><span>{block.language}</span><CopyButton value={block.code}/></div>
      <pre tabIndex={0} aria-label={block.language+' code'}><code>{highlight(block.code,block.language).map((token,index)=>
        <span key={index} data-token={token.kind}>{token.text}</span>)}</code></pre></div>;
    case 'video':
    case 'embed':
    case 'bookmark': return block.src ? <figure id={id}><iframe className="doc-embed" src={block.src} title={block.caption.map(run=>run.text).join('') || 'Embedded video'}
      loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allowFullScreen/>
      {!!block.caption.length && <figcaption><RichText runs={block.caption}/></figcaption>}</figure>
      : <p id={id}><ArticleLink href={block.href}>{block.caption.length ? block.caption.map(run=>run.text).join('') : 'Open resource'}</ArticleLink></p>;
    case 'related': return <p id={id} className="related-link"><ArticleLink href={block.href}>{block.title}</ArticleLink> <ArrowUpRight size={15} aria-hidden="true"/></p>;
    default: return null;
  }
}

function Pagination({page,pages}) {
  const index = pages.findIndex(item=>item.slug===page.slug);
  const previous = pages[index-1];
  const next = pages[index+1];
  return <nav className="article-pagination" aria-label="Page navigation">
    {previous ? <Link href={articlePath(previous.slug)} prefetch={false} rel="prev"><ArrowLeft size={17} aria-hidden="true"/>
      <span><small>Previous</small><strong>{previous.title}</strong></span></Link> : <span/>}
    <Link className="page-next" href={next ? articlePath(next.slug) : '/'} prefetch={false} rel={next ? 'next' : undefined}>
      <span><small>{next ? 'Next' : 'Documentation'}</small><strong>{next?.title ?? 'Back to overview'}</strong></span><ArrowRight size={17} aria-hidden="true"/>
    </Link>
  </nav>;
}

export function Article({page,article,pages}) {
  const descriptionMatches = article.blocks[0]?.type==='paragraph' &&
    article.blocks[0].runs.map(run=>run.text).join('').trim()===page.description;
  return <div className="article-layout" data-has-contents={article.headings.length>=2}>
    <article className="article">
      <nav className="breadcrumbs" aria-label="Breadcrumbs"><Link href="/" prefetch={false}>Docs</Link><ChevronRight size={14} aria-hidden="true"/>
        <span>{page.section}</span><ChevronRight size={14} aria-hidden="true"/><span aria-current="page">{page.title}</span></nav>
      {page.slug==='outsyd-pro'
        ? <h1 className="wordmark-title"><Wordmark/> Pro</h1>
        : <h1>{page.title}</h1>}
      {page.description && !descriptionMatches && <p className="article-intro">{page.description}</p>}
      <div className="article-body"><Blocks blocks={article.blocks}/></div>
      <Pagination page={page} pages={pages}/>
    </article>
    <ArticleContents headings={article.headings}/>
  </div>;
}
