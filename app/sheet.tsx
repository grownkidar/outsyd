'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Sheet({ label, children, close }: { label: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return <dialog ref={ref} aria-label={label} onCancel={close} onClick={(event) => {
    if (event.target === event.currentTarget) close();
  }}>
    <div className="sheet">
      <div className="sheet-head">
        <h2>{label}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={close}><X size={22}/></button>
      </div>
      {children}
    </div>
  </dialog>;
}
