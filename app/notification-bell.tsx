'use client';

import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useActivity } from './activity';
import { NotificationList } from './notifications/notification-list';

export function NotificationBell({mobile = false}:{mobile?:boolean}) {
  const {unread} = useActivity();
  const [expanded,setExpanded] = useState(false);
  const popoverId = useId();
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if (!expanded) return;
    function outside(event:PointerEvent) {
      if (!group.current?.contains(event.target as Node)) setExpanded(false);
    }
    function escape(event:KeyboardEvent) {
      if (event.key === 'Escape') { setExpanded(false); trigger.current?.focus(); }
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
    };
  },[expanded]);
  const label = unread ? `Notifications, ${unread} unread` : 'Notifications';
  const icon = <><Bell size={21} aria-hidden="true"/>{unread > 0 && <i className="status-dot" aria-hidden="true"/>}</>;
  if (mobile) return <Link className="notification-bell" aria-label={label} href="/notifications">{icon}</Link>;
  return <div ref={group} className="notification-anchor">
    <button className="notification-bell" type="button" aria-label={label} aria-expanded={expanded} aria-controls={popoverId}
      ref={trigger} onClick={()=>setExpanded((value)=>!value)}>{icon}</button>
    {expanded && <section className="notification-popover stack" id={popoverId} aria-label="Notifications">
      <div className="notification-heading"><h2>Notifications</h2><Link className="plain" href="/notifications" onClick={()=>setExpanded(false)}>View all</Link></div>
      <NotificationList compact close={()=>setExpanded(false)}/>
    </section>}
  </div>;
}
