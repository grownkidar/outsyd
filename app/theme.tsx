'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

const preferenceKey = 'outsyd:theme';
const changeEvent = 'outsyd-theme-change';
type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

function themePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(preferenceKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {}
  return 'system';
}

export function setThemePreference(preference:ThemePreference) {
  try {
    if (preference === 'system') localStorage.removeItem(preferenceKey);
    else localStorage.setItem(preferenceKey,preference);
  } catch {}
  document.documentElement.dataset.theme = preference === 'system'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' : preference;
  window.dispatchEvent(new Event(changeEvent));
}

export function useThemePreference() {
  return useSyncExternalStore(subscribe,themePreference,()=> 'system' as const);
}

function subscribe(notify: () => void) {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const sync = () => {
    let preference: string | null = null;
    try { preference = localStorage.getItem(preferenceKey); } catch {}
    document.documentElement.dataset.theme = preference === 'light' || preference === 'dark'
      ? preference : system.matches ? 'dark' : 'light';
    notify();
  };
  system.addEventListener('change',sync);
  window.addEventListener('storage',sync);
  window.addEventListener(changeEvent,notify);
  return () => {
    system.removeEventListener('change',sync);
    window.removeEventListener('storage',sync);
    window.removeEventListener(changeEvent,notify);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe,() => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',() => 'dark');
}

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === 'light' ? 'dark' : 'light';
  return <button type="button" className="theme-toggle" aria-label={'Use ' + next + ' mode'} title={'Use ' + next + ' mode'}
    onClick={() => setThemePreference(next)}>{theme === 'light' ? <Moon size={19} aria-hidden="true"/> : <Sun size={19} aria-hidden="true"/>}</button>;
}
