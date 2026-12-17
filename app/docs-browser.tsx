'use client';

import { useRef,useState,type ReactNode } from 'react';
import { docsUrl } from '@/lib/help';
import { Sheet } from './sheet';

export function DocsBrowserLink({children,path='/',className='plain'}:{children:ReactNode;path?:string;className?:string}) {
  const [open,setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    window.requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  return <>
    <button ref={trigger} type="button" className={'docs-browser-trigger '+className} aria-haspopup="dialog" onClick={()=>setOpen(true)}>{children}</button>
    {open && <Sheet label="Open Outsyd Docs?" close={close}>
      <p>The help page opens in your browser.</p>
      <div className="ticket-actions">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <a className="button primary" href={docsUrl(path,window.location.hostname)} target="_blank" rel="noopener noreferrer" onClick={close}>Open in browser</a>
      </div>
    </Sheet>}
  </>;
}
