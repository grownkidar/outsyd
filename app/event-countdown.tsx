'use client';

import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

export function EventCountdown({startsAt,showLabel = false}:{startsAt:string;showLabel?:boolean}) {
  const start = Date.parse(startsAt);
  const [now,setNow] = useState<number|null>(null);

  useEffect(()=>{
    if (!Number.isFinite(start)) return;
    let timer: number | undefined;
    function tick() {
      const current = Date.now();
      setNow(current);
      const remaining = start-current;
      if (remaining > 0) timer = window.setTimeout(tick,remaining%1000 || 1000);
    }
    tick();
    return ()=>window.clearTimeout(timer);
  },[start]);

  if (now===null || !Number.isFinite(start) || start<=now) return null;
  const seconds = Math.ceil((start-now)/1000);
  const days = Math.floor(seconds/86400);
  const parts = [Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60];
  return <span className="ticket-countdown" role="timer" aria-label={`Event starts in ${days} days, ${parts[0]} hours, ${parts[1]} minutes and ${parts[2]} seconds`}>
    <Clock size={15} aria-hidden="true"/>
    {showLabel && <span aria-hidden="true">Starts in</span>}
    <span aria-hidden="true">{days > 0 ? `${days}d ` : ''}{parts.map(value=>String(value).padStart(2,'0')).join(':')}</span>
  </span>;
}
