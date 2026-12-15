'use client';

import { useEffect,useState } from 'react';
import { useAccount } from '../../account';
import { Sheet } from '../../sheet';

type Settings = {active:boolean;domain:'test'|'live'};

export function MaintenanceControls() {
  const {api} = useAccount();
  const [settings,setSettings] = useState<Settings>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    api<Settings>('/api/maintenance?view=admin',{signal:controller.signal}).then(data=>{
      if (!controller.signal.aborted) setSettings(data);
    }).catch(cause=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load maintenance settings.');
    });
    return ()=>controller.abort();
  },[api]);

  async function change(active:boolean) {
    if (busy) return;
    setBusy(true);setError('');
    try {
      setSettings(await api<Settings>('/api/maintenance',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({active})}));
      setConfirm(false);
      window.dispatchEvent(new Event('outsyd:maintenance'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save maintenance settings.');
    } finally {setBusy(false);}
  }

  return <section className="profile-panel stack">
    <h2>Maintenance mode</h2>
    {!settings && !error && <p role="status">Loading workspace status…</p>}
    {error && !confirm && <p className="danger" role="alert">{error}</p>}
    {settings && <>
      <p role="status">{settings.domain==='live' ? 'Live' : 'Test'} workspace · {settings.active ? 'Maintenance is on' : 'App is open'}</p>
      <div className="pro-actions"><button className="button primary" type="button" disabled={busy}
        onClick={()=>{
          if (settings.active) { void change(false); return; }
          setError('');
          setConfirm(true);
        }}>
        {settings.active ? 'Reopen Outsyd' : 'Enable maintenance'}
      </button></div>
    </>}
    {confirm && <Sheet label="Enable maintenance" close={()=>{if(!busy) setConfirm(false);}}>
      <p>Visitors to this workspace will see the maintenance screen until an admin reopens Outsyd.</p>
      {error && <p className="danger" role="alert">{error}</p>}
      <button className="button primary" type="button" disabled={busy} onClick={()=>void change(true)}>
        {busy ? 'Enabling…' : 'Enable maintenance'}
      </button>
    </Sheet>}
  </section>;
}
