import Link from 'next/link';
import { ArrowRight, Code2 } from 'lucide-react';
import { BrandIcon } from '../components/brand-icon.jsx';
import { Wordmark } from '../components/wordmark.jsx';
import { articlePath,sections,titleForSection } from '../lib/sections.mjs';
import { getCatalog,siteOrigin } from '../lib/server.mjs';

const description = 'Learn how to find events, buy and transfer tickets, and manage events on Outsyd.';

export function generateMetadata() {
  return { description, alternates:siteOrigin ? {canonical:'/'} : undefined,
    openGraph:{title:'Outsyd Docs',description,type:'website',...(siteOrigin && {url:'/'})} };
}

export default async function Home() {
  const {state,pages} = await getCatalog();
  const first = pages.find(page=>page.slug==='getting-started') ?? pages[0];
  const groups = sections.flatMap(section=>{
    const entry = (section.name==='Getting Started' && first?.section===section.name ? first : pages.find(page=>page.section===section.name));
    return entry ? [{...section,entry}] : [];
  });
  return <div className="docs-home">
    <section className="home-intro" aria-labelledby="docs-title">
      <h1 className="wordmark-title" id="docs-title"><Wordmark/> Docs</h1>
      <p className="home-lead">Find events, get tickets, and run your own events.</p>
      <p>Guides for attendees, promoters, door teams, and developers working with public event links.</p>
      {first && <Link href={articlePath(first.slug)} className="docs-primary" prefetch={false}>Get Started <ArrowRight size={17} aria-hidden="true"/></Link>}
    </section>
    {groups.length ? <section className="home-topics" aria-label="Documentation topics">
      {groups.map(group=><Link key={group.name} href={articlePath(group.entry.slug)} prefetch={false} className="topic">
          <div className="topic-heading">
            {group.icon==='code' ? <Code2 size={18} aria-hidden="true"/> : <BrandIcon name={group.icon}/>}
            <h2>{titleForSection(group.name)}</h2><ArrowRight size={16} aria-hidden="true"/>
          </div>
          <p>{group.description}</p>
        </Link>)}
    </section> : <p className="docs-notice" role="status">{state==='unavailable' ? 'Documentation is temporarily unavailable. Please try again shortly.'
      : 'Articles will appear here when they are published.'}</p>}
  </div>;
}
