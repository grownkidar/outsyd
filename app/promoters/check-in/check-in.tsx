'use client';

import { useCallback,useEffect,useRef,useState,type FormEvent } from 'react';
import { ScanLine } from 'lucide-react';
import { useAccount } from '../../account';

type Detection = {rawValue:string};
type Detector = {detect:(source:HTMLVideoElement)=>Promise<Detection[]>};
type DetectorConstructor = new (options:{formats:string[]})=>Detector;

export function CheckIn({event}:{event:string}) {
  const {api} = useAccount();
  const [code,setCode] = useState('');
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState('');
  const [error,setError] = useState('');
  const [camera,setCamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const pending = useRef(false);
  const submit = useCallback(async(value:string)=>{
    if (!value.trim() || pending.current) return;
    pending.current=true;setBusy(true);setError('');setResult('');
    try {
      await api('/api/promoters',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'check-in',event,code:value.trim()}),
      });
      setCode('');setResult('Ticket checked in.');
    } catch (cause) {setError(cause instanceof Error ? cause.message : 'Could not check in this ticket.');}
    finally {pending.current=false;setBusy(false);}
  },[api,event]);
  useEffect(()=>{
    if (!camera) return;
    const Detector = (window as Window & {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices) return;
    let closed=false;
    let stream:MediaStream|undefined;
    let timer:ReturnType<typeof setTimeout>;
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        const preview = video.current;
        if (closed || !preview || !Detector) {stream.getTracks().forEach(track=>track.stop());return;}
        preview.srcObject=stream;
        await preview.play();
        const detector = new Detector({formats:['qr_code']});
        async function scan() {
          if (closed || !preview) return;
          try {
            const [value] = await detector.detect(preview);
            if (closed) return;
            if (value?.rawValue) {setCamera(false);void submit(value.rawValue);return;}
          } catch { /* Wait for the next available frame. */ }
          timer=setTimeout(()=>void scan(),180);
        }
        void scan();
      } catch {
        if (!closed) {setCamera(false);setError('Camera unavailable. Paste a ticket code or use a QR scanner.');}
      }
    }
    void open();
    return ()=>{closed=true;clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());};
  },[camera,submit]);
  function startCamera() {
    setError('');setResult('');
    const available = (window as Window & {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
    if (!available || !navigator.mediaDevices) {setError('This browser needs a QR scanner or a pasted ticket code.');return;}
    setCamera(true);
  }
  function manual(form:FormEvent<HTMLFormElement>) {
    form.preventDefault();
    void submit(code);
  }
  return <section className="profile-panel pro-panel check-in-panel">
    <h2>Scan a ticket</h2>
    <p className="muted">Ask the attendee to open their ticket QR code. Each ticket admits one guest.</p>
    {camera && <video className="check-in-camera" ref={video} playsInline muted/>}
    <button type="button" className="button secondary" disabled={busy} onClick={camera ? ()=>setCamera(false) : startCamera}>
      <ScanLine size={18}/> {camera ? 'Close camera' : 'Open camera'}
    </button>
    <form className="stack" onSubmit={manual}>
      <label className="field">Entry code<input autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={420} required
        value={code} onChange={input=>setCode(input.target.value)}/></label>
      <button className="button primary" disabled={busy || !code.trim()}>{busy ? 'Checking ticket…' : 'Check in'}</button>
    </form>
    {result && <p role="status">{result}</p>}
    {error && <p className="danger" role="alert">{error}</p>}
  </section>;
}
