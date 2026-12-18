'use client';

import { ChevronRight,MessageCircle } from 'lucide-react';
import { useRef,useState,type FormEvent } from 'react';
import { feedbackKinds,feedbackLabels,feedbackMessageLimit,type BetaFeedbackItem } from '@/lib/beta-feedback';
import { useAccount } from '../account';
import { Sheet } from '../sheet';

export function BetaFeedbackRow() {
  const {api} = useAccount();
  const [open,setOpen] = useState(false);
  const [kind,setKind] = useState<BetaFeedbackItem['kind']>('suggestion');
  const [message,setMessage] = useState('');
  const [done,setDone] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const draft = useRef<{requestId:string;kind:string;message:string}>(null);

  function close() {
    setOpen(false);
    setError('');
    setDone(false);
  }

  async function send(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const text = message.trim();
    if (!text) { setError('Write a message before sending feedback.'); return; }
    if (draft.current?.kind!==kind || draft.current.message!==text) {
      draft.current = {kind,message:text,requestId:crypto.randomUUID()};
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/beta-feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft.current)});
      draft.current = null;
      setKind('suggestion');
      setMessage('');
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send feedback. Try again.');
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" className="plain settings-row feedback-row" aria-haspopup="dialog" onClick={()=>{setDone(false);setOpen(true);}}>
      <span><MessageCircle size={18} aria-hidden="true"/>Send feedback</span><ChevronRight size={17} aria-hidden="true"/>
    </button>
    {open && (done ? <Sheet label="Thanks for your feedback" close={close}>
      <p role="status">Your message was sent to the Outsyd team.</p>
      <div className="ticket-actions"><button type="button" className="button primary" onClick={close}>Done</button></div>
    </Sheet> : <Sheet label="Send feedback" close={close}>
      <form onSubmit={send}>
        <label className="field">Type<select value={kind} disabled={busy} onChange={event=>{
          const value = event.target.value;
          if (value==='suggestion' || value==='problem') setKind(value);
        }}>{feedbackKinds.map(value=><option value={value} key={value}>{feedbackLabels[value]}</option>)}</select></label>
        <label className="field">Your message<textarea value={message} required maxLength={feedbackMessageLimit} rows={4}
          disabled={busy} placeholder="What would you like us to know?" onChange={event=>setMessage(event.target.value)}/></label>
        <p className="muted">Your username will be visible to the Outsyd team.</p>
        {error && <p role="alert" className="danger">{error}</p>}
        <div className="ticket-actions"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary" disabled={busy}>{busy?'Sending…':'Send feedback'}</button></div>
      </form>
    </Sheet>)}
  </>;
}
