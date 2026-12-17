'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../theme';

type Theme = 'light' | 'dark';
const storageKey = 'outsyd:landing-theme';
const LandingAppearance = createContext<{theme:Theme;choose:(theme:Theme)=>void} | null>(null);

export function LandingTheme({className,children}:{className:string;children:ReactNode}) {
  const appTheme = useTheme();
  const [preference,setPreference] = useState<Theme|null>(null);
  useEffect(()=>{
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved==='light' || saved==='dark') setPreference(saved);
    } catch {}
  },[]);
  function choose(theme:Theme) {
    setPreference(theme);
    try { localStorage.setItem(storageKey,theme); } catch {}
  }
  return <LandingAppearance.Provider value={{theme:preference ?? appTheme,choose}}>
    <div className={className} data-landing-theme={preference ?? undefined}>{children}</div>
  </LandingAppearance.Provider>;
}

export function LandingThemeToggle() {
  const appearance = useContext(LandingAppearance);
  if (!appearance) return null;
  const next = appearance.theme==='light' ? 'dark' : 'light';
  const label = 'Use '+next+' mode';
  return <button type="button" className="theme-toggle" aria-label={label} title={label}
    onClick={()=>appearance.choose(next)}>{next==='dark' ? <Moon size={19} aria-hidden="true"/> : <Sun size={19} aria-hidden="true"/>}</button>;
}
