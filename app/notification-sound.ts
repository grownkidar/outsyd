'use client';

import { useEffect,useRef } from 'react';
import type { Notice } from '@/lib/activity';

function playChime(audio:AudioContext) {
  const start = audio.currentTime + 0.01;
  for (const [index,frequency] of [660,880].entries()) {
    const at = start + index*0.085;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001,at);
    gain.gain.exponentialRampToValueAtTime(0.10,at+0.012);
    gain.gain.exponentialRampToValueAtTime(0.001,at+0.19);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.onended = ()=>{ oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(at);
    oscillator.stop(at+0.20);
  }
}

export function useNotificationSound(owner:string|undefined,notices:Notice[]|undefined,enabled:boolean) {
  const context = useRef<AudioContext|null>(null);
  const pending = useRef(false);
  const history = useRef<{owner:string;seen:Set<string>}|null>(null);

  useEffect(()=>{
    if (!owner || !enabled || typeof AudioContext==='undefined') return;
    let active = true;
    function unlock() {
      try {
        const audio = context.current ??= new AudioContext();
        const ready = audio.state==='running' ? Promise.resolve() : audio.resume();
        void ready.then(()=>{
          if (!active || !pending.current || audio.state!=='running') return;
          pending.current = false;
          playChime(audio);
        }).catch(()=>{});
      } catch { /* The browser can disable audio. */ }
    }
    document.addEventListener('click',unlock,true);
    document.addEventListener('keydown',unlock,true);
    return ()=>{
      active = false;
      pending.current = false;
      document.removeEventListener('click',unlock,true);
      document.removeEventListener('keydown',unlock,true);
      const audio = context.current;
      context.current = null;
      if (audio) void audio.close().catch(()=>{});
    };
  },[owner,enabled]);

  useEffect(()=>{
    if (!owner) {
      history.current = null;
      return;
    }
    if (!notices) return;
    const previous = history.current?.owner===owner ? history.current.seen : null;
    const arrived = previous && notices.some(notice=>notice.unread && !previous.has(notice.id));
    const seen = new Set(previous);
    for (const notice of notices) seen.add(notice.id);
    history.current = {owner,seen:seen.size>400 ? new Set([...seen].slice(-400)) : seen};
    if (!arrived || !enabled || typeof AudioContext==='undefined') return;
    if (context.current?.state==='running') playChime(context.current);
    else pending.current = true;
  },[owner,notices,enabled]);
}
