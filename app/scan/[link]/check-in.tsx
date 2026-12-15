'use client';

import { useCallback,useEffect,useRef,useState,type FormEvent } from 'react';
import { CheckCircle2, CircleAlert, ScanLine } from 'lucide-react';
import { eventDate } from '@/lib/catalog';
import type { TicketActivation } from '@/lib/ticket-view';
import { useAccount } from '../../account';

export function CheckIn({link}:{link:string}) {
  const {api} = useAccount();
  const [code,setCode] = useState('');
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<TicketActivation|null>(null);
  const [error,setError] = useState('');
  const [camera,setCamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const pending = useRef(false);
  const submit = useCallback(async(value:string)=>{
    if (!value.trim() || pending.current) return;
    pending.current=true;setBusy(true);setError('');setResult(null);
    try {
      const activation = await api<TicketActivation>('/api/promoters',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'check-in',link,code:value.trim()}),
      });
      setCode('');setResult(activation);
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not activate this ticket.');}
    finally {pending.current=false;setBusy(false);}
  },[api,link]);
  useEffect(()=>{
    if (!camera) return;
    let closed=false;
    let stream:MediaStream|undefined;
    let timer:ReturnType<typeof setTimeout>;
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        const preview = video.current;
        if (closed || !preview) {stream.getTracks().forEach(track=>track.stop());return;}
        preview.srcObject=stream;
        await preview.play();
        const {default:readQr} = await import('jsqr');
        const canvas = document.createElement('canvas');
        const frame = canvas.getContext('2d',{willReadFrequently:true});
        if (!frame) throw new Error('Camera frames are unavailable.');
        function scan() {
          if (closed || !preview || !frame) return;
          if (preview.readyState>=2 && preview.videoWidth && preview.videoHeight) {
            try {
              const scale = Math.min(1,720/preview.videoWidth);
              const width = Math.max(1,Math.round(preview.videoWidth*scale));
              const height = Math.max(1,Math.round(preview.videoHeight*scale));
              if (canvas.width!==width) canvas.width=width;
              if (canvas.height!==height) canvas.height=height;
              frame.drawImage(preview,0,0,width,height);
              const qr = readQr(frame.getImageData(0,0,width,height).data,width,height);
              if (qr?.data.startsWith('outsyd-entry.')) {setCamera(false);void submit(qr.data);return;}
            } catch { /* The camera may briefly stop delivering frames. */ }
          }
          timer=setTimeout(scan,180);
        }
        scan();
      } catch {
        if (!closed) {setCamera(false);setError('Camera unavailable. Paste a ticket code or use a QR scanner.');}
      }
    }
    void open();
    return ()=>{closed=true;clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());};
  },[camera,submit]);
  function startCamera() {
    setError('');setResult(null);
    if (!navigator.mediaDevices?.getUserMedia) {setError('Open Outsyd over HTTPS for camera access, or paste an entry code.');return;}
    setCamera(true);
  }
  function manual(form:FormEvent<HTMLFormElement>) {
    form.preventDefault();
    void submit(code);
  }
  return <section className="profile-panel pro-panel check-in-panel">
    <h2>Activate a ticket</h2>
    <p className="muted">Ask the attendee to open their ticket QR code. A valid scan activates one admission.</p>
    {camera && <video className="check-in-camera" ref={video} playsInline muted/>}
    <button type="button" className="button secondary" disabled={busy} onClick={camera ? ()=>setCamera(false) : startCamera}>
      <ScanLine size={18} aria-hidden="true"/> {camera ? 'Close camera' : result ? 'Scan next ticket' : 'Open camera'}
    </button>
    <form className="stack" onSubmit={manual}>
      <label className="field">Entry code<input autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={420} required
        value={code} onChange={input=>setCode(input.target.value)}/></label>
      <button className="button primary" disabled={busy || !code.trim()}>{busy ? 'Checking ticket…' : 'Activate ticket'}</button>
    </form>
    {result && <div className="notice stack ticket-activation-result" role="status">
      <strong className={result.already_activated ? 'danger' : 'ticket-owned'}>
        {result.already_activated ? <CircleAlert size={20} aria-hidden="true"/> : <CheckCircle2 size={20} aria-hidden="true"/>}{' '}
        {result.already_activated ? 'Already activated' : 'Ticket activated'}
      </strong>
      <span>{result.event_title} · {result.ticket_tier}</span>
      <span className="muted">{eventDate(result.activated_at,true)} WAT</span>
      <span>{result.already_activated ? 'Entry was already recorded for this ticket.' : 'Verified. Admit one guest.'}</span>
    </div>}
    {error && <p className="danger" role="alert">{error}</p>}
  </section>;
}
