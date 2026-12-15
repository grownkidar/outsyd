'use client';

import { useState,type ReactNode } from 'react';
import { outsydHandbookUrl } from '@/lib/help';
import { Sheet } from './sheet';

export function DocsBrowserAction({href=outsydHandbookUrl,onOpen}:{href?:string;onOpen?:()=>void}) {
  return <a className="button primary" href={href} target="_blank" rel="noopener noreferrer" onClick={onOpen}>Open in browser</a>;
}

export function DocsBrowserLink({children,href=outsydHandbookUrl,className='plain'}:{children:ReactNode;href?:string;className?:string}) {
  const [open,setOpen] = useState(false);
  const close = ()=>setOpen(false);
  return <>
    <button type="button" className={'docs-browser-trigger '+className} aria-haspopup="dialog" onClick={()=>setOpen(true)}>{children}</button>
    {open && <Sheet label="Open Outsyd Docs?" close={close}>
      <p>The help page opens in your browser.</p>
      <div className="ticket-actions">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <DocsBrowserAction href={href} onOpen={close}/>
      </div>
    </Sheet>}
  </>;
}
