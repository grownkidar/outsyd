'use client';

import { useEffect, useState } from 'react';

const savedEventsKey = 'outsyd:saved-events';

export function useSavedEvents() {
  const [savedIds,setSavedIds] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(savedEventsKey) ?? '[]');
      setSavedIds(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setSavedIds([]);
    }
  },[]);
  useEffect(() => {
    if (savedIds !== null) {
      try { localStorage.setItem(savedEventsKey,JSON.stringify(savedIds)); } catch {}
    }
  },[savedIds]);

  function toggleSaved(id: string) {
    setSavedIds((previous) => previous?.includes(id) ? previous.filter((item) => item !== id) : [...(previous ?? []),id]);
  }

  return {savedIds,toggleSaved};
}
