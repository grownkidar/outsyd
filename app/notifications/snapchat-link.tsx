'use client';

import Script from 'next/script';
import { useRef } from 'react';

type SnapWindow = Window & {snap?:{creativekit?:{initalizeShareButtons?:(links:HTMLAnchorElement[])=>void}}};

export function SnapchatLink({eventHref}:{eventHref:string}) {
  const link = useRef<HTMLAnchorElement>(null);
  const connected = useRef<HTMLAnchorElement|null>(null);
  return <>
    <a className="plain notification-snap snapchat-share-button" href="snapchat://" ref={link}
      onClick={event=>{
        if (connected.current) return;
        if (!window.matchMedia('(pointer:coarse)').matches) {
          event.preventDefault();
          window.location.assign('https://www.snapchat.com/share?link='+encodeURIComponent(new URL(eventHref,window.location.origin).href));
        }
      }}>Open Snapchat</a>
    <Script src="https://sdk.snapkit.com/js/v1/create.js" strategy="lazyOnload" onReady={()=>{
      const anchor = link.current;
      const sdk = (window as SnapWindow).snap?.creativekit;
      if (!anchor || !sdk?.initalizeShareButtons || connected.current===anchor) return;
      const eventUrl = new URL(eventHref,window.location.origin).href;
      anchor.dataset.shareUrl = eventUrl;
      anchor.href = 'https://www.snapchat.com/share?link='+encodeURIComponent(eventUrl);
      sdk.initalizeShareButtons([anchor]);
      connected.current=anchor;
    }}/>
  </>;
}
