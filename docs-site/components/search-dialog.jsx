'use client';

import { useEffect,useRef,useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Search, X } from 'lucide-react';

export function SearchDialog({trigger,close}) {
  const router = useRouter();
  const dialog = useRef(null);
  const input = useRef(null);
  const [query,setQuery] = useState('');
  const [state,setState] = useState('idle');
  const [results,setResults] = useState([]);
  const [active,setActive] = useState(0);

  useEffect(()=>{
    const element = dialog.current;
    const prior = document.activeElement;
    element.showModal();
    input.current?.focus({preventScroll:true});
    return ()=>{
      element.close();
      const restore = prior instanceof HTMLElement && prior!==document.body && prior.getClientRects().length ? prior : trigger.current;
      restore?.focus({preventScroll:true});
    };
  },[trigger]);

  useEffect(()=>{
    if (query.trim().length<2) return;
    const controller = new AbortController();
    const timer = setTimeout(async()=>{
      try {
        const response = await fetch('/api/search?'+new URLSearchParams({q:query.trim()}),{signal:controller.signal});
        const result = await response.json();
        if (!controller.signal.aborted) {
          setResults(result.results ?? []);
          setActive(0);
          setState(result.state);
        }
      } catch {
        if (!controller.signal.aborted) setState('unavailable');
      }
    },240);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[query]);

  function select(result) {
    if (!result) return;
    close();
    router.push(result.href);
  }
  function handleKey(event) {
    if (!results.length) return;
    if (event.key==='Enter') {
      event.preventDefault();
      select(results[active]);
    } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      const index = (active+results.length+(event.key==='ArrowDown' ? 1 : -1))%results.length;
      setActive(index);
      document.getElementById('doc-result-'+index)?.scrollIntoView({block:'nearest'});
    }
  }

  return <dialog className="search-dialog" ref={dialog} aria-label="Search documentation" onCancel={close}
    onClick={event=>{if (event.target===event.currentTarget) close();}}>
    <div className="search-inner">
      <div className="search-field"><Search size={19} aria-hidden="true"/>
        <input ref={input} aria-label="Search docs" role="combobox" aria-autocomplete="list" aria-controls="doc-search-results"
          aria-expanded={results.length>0} aria-activedescendant={results.length ? 'doc-result-'+active : undefined}
          placeholder="Search documentation…" maxLength={100} value={query} onKeyDown={handleKey}
          onChange={event=>{setQuery(event.target.value);setResults([]);setState(event.target.value.trim().length>=2 ? 'loading' : 'idle');}}/>
        <button className="icon-button" type="button" onClick={close} aria-label="Close search"><X size={19} aria-hidden="true"/></button>
      </div>
      {state==='loading' && <p className="search-feedback" role="status">Searching docs…</p>}
      {state==='unavailable' && <p className="search-feedback" role="status">Search is temporarily unavailable. Try again shortly.</p>}
      {state==='setup' && <p className="search-feedback" role="status">Published articles will appear here when they are available.</p>}
      {state==='partial' && <p className="search-feedback" role="status">Some articles are temporarily unavailable.</p>}
      {state==='ready' && !results.length && <p className="search-feedback" role="status">No articles match “{query.trim()}”.</p>}
      <ul id="doc-search-results" role="listbox" aria-label="Search results" hidden={!results.length}>
        {results.map((result,index)=><li key={result.href} id={'doc-result-'+index} role="option" aria-selected={index===active}
          onPointerMove={()=>setActive(index)} onClick={()=>select(result)}>
          <div><small>{result.category}</small><strong>{result.title}{result.heading && <span> · {result.heading}</span>}</strong>
            {result.excerpt && <p>{result.excerpt}</p>}</div><ArrowUpRight size={17} aria-hidden="true"/>
        </li>)}
      </ul>
      <div className="search-keys" aria-hidden="true"><kbd>↑</kbd> <kbd>↓</kbd> to select <kbd>↵</kbd> to open <kbd>Esc</kbd> to close</div>
    </div>
  </dialog>;
}
