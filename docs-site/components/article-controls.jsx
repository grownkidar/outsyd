'use client';

import { useEffect,useRef,useState } from 'react';
import { Check, ChevronDown, Copy, Link2 } from 'lucide-react';

export function CopyButton({value,section=false}) {
  const [notice,setNotice] = useState('');
  const timer = useRef();
  useEffect(()=>()=>clearTimeout(timer.current),[]);

  async function copy() {
    try {
      const content = section ? new URL('#'+value,location.href).href : value;
      await navigator.clipboard.writeText(content);
      setNotice('Copied');
    } catch { setNotice('Copy unavailable'); }
    clearTimeout(timer.current);
    timer.current = setTimeout(()=>setNotice(''),2400);
  }

  const Icon = notice==='Copied' ? Check : section ? Link2 : Copy;
  return <span className={section ? 'heading-copy' : 'code-copy'}>
    <button className="icon-button" aria-label={section ? 'Copy link to this section' : 'Copy code'} onClick={copy} type="button">
      <Icon size={15} aria-hidden="true"/>
    </button><span className="copy-status" role="status">{notice}</span>
  </span>;
}

export function ArticleContents({headings}) {
  const [active,setActive] = useState(headings[0]?.id);
  useEffect(()=>{
    if (!headings.length) return;
    const sections = headings.map(item=>document.getElementById(item.id)).filter(Boolean);
    let frame;
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(()=>{
        let current = sections[0];
        for (const heading of sections) {
          if (heading.getBoundingClientRect().top>125) break;
          current = heading;
        }
        if (window.scrollY>0 && window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-3) current=sections.at(-1);
        setActive(current?.id);
      });
    }
    update();
    window.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update);
    window.addEventListener('hashchange',update);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll',update);
      window.removeEventListener('resize',update);
      window.removeEventListener('hashchange',update);
    };
  },[headings]);

  if (headings.length<2) return null;
  const links = <ul>{headings.map(heading=><li key={heading.id} data-level={heading.level}>
    <a href={'#'+heading.id} onClick={()=>setActive(heading.id)} aria-current={active===heading.id ? 'location' : undefined}>{heading.title}</a>
  </li>)}</ul>;
  return <aside className="article-contents" aria-label="On this page">
    <nav className="contents-desktop" aria-label="On this page"><h2>On this page</h2>{links}</nav>
    <details className="contents-compact"><summary>On this page <ChevronDown size={15} aria-hidden="true"/></summary>{links}</details>
  </aside>;
}
