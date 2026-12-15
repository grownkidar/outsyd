'use client';

import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { profileComplete } from '@/lib/profile';
import { useAccount } from './account';
import { useActivity } from './activity';
import { Sheet } from './sheet';

const subscriptionUrl = '/api/push/subscription';
const workerPath = '/push-sw.js';
const deviceOwner = 'outsyd:push-owner';
const getChoice = (name:string)=>{try {return localStorage.getItem(name);} catch {return null;}};
const saveChoice = (name:string,value:string)=>{try {localStorage.setItem(name,value);} catch {}};
const supported = ()=>window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

async function currentRegistration() {
  if (!('serviceWorker' in navigator)) return undefined;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.active?.scriptURL===new URL(workerPath,location.origin).href ? registration : undefined;
}

async function unsubscribe(registration:ServiceWorkerRegistration|undefined) {
  if (!registration) return;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) await subscription.unsubscribe();
  for (const notification of await registration.getNotifications()) notification.close();
}

function requestBody(method:'POST'|'DELETE',value:object) {
  return {method,headers:{'Content-Type':'application/json'},body:JSON.stringify(value)};
}

type Controls = {enabled:boolean;busy:boolean;available:boolean;message:string;error:string;toggle:()=>void};
const DeviceContext = createContext<Controls|null>(null);

export function DeviceNotifications({children}:{children:ReactNode}) {
  const {ready,accountId,profile,api} = useAccount();
  const {homeCity,deactivated,loading} = useActivity();
  const pathname = usePathname();
  const [config,setConfig] = useState<{owner:string;publicKey:string|null}>();
  const [permission,setPermission] = useState<NotificationPermission>();
  const [worker,setWorker] = useState<{owner:string;registration:ServiceWorkerRegistration}>();
  const [enabled,setEnabled] = useState(false);
  const [busy,setBusy] = useState(false);
  const [deferred,setDeferred] = useState<string>();
  const [error,setError] = useState('');
  const [revision,refresh] = useState(0);
  const updating = useRef(false);
  const currentOwner = useRef(accountId);
  currentOwner.current = accountId;
  const publicKey = config?.owner===accountId ? config?.publicKey : null;
  const eligible = Boolean(accountId && profileComplete(profile) && !deactivated);
  const choiceKey = 'outsyd:push-prompt:'+accountId;
  const registration = worker?.owner===accountId ? worker?.registration : undefined;

  useEffect(()=>{
    if (!eligible || !accountId) return;
    const controller = new AbortController();
    void api<{publicKey:string|null}>(subscriptionUrl,{signal:controller.signal}).then(({publicKey})=>{
      if (!controller.signal.aborted) setConfig({owner:accountId,publicKey});
    }).catch(()=>{});
    return ()=>controller.abort();
  },[api,accountId,eligible]);

  useEffect(()=>{
    if (!ready || !supported()) return;
    let cancelled = false;
    async function sync() {
      if (updating.current || cancelled) return;
      setPermission(Notification.permission);
      let active = await currentRegistration();
      if (cancelled) return;
      if (!accountId || getChoice(deviceOwner)!==accountId) {
        setEnabled(false);
        await unsubscribe(active);
      }
      if (!accountId || !eligible || !publicKey || cancelled) return;
      if (!active) {
        await navigator.serviceWorker.register(workerPath);
        active = await navigator.serviceWorker.ready;
      }
      const subscription = await active.pushManager.getSubscription();
      if (cancelled) return;
      setWorker({owner:accountId,registration:active});
      setEnabled(Boolean(subscription && Notification.permission==='granted'));
      if (subscription && Notification.permission==='granted') {
        await api(subscriptionUrl,requestBody('POST',{...subscription.toJSON(),city:homeCity}));
      }
    }
    const update = ()=>void sync().catch(()=>{});
    update();
    window.addEventListener('focus',update);
    return ()=>{cancelled=true;window.removeEventListener('focus',update);};
  },[ready,accountId,publicKey,api,homeCity,eligible,revision]);

  function dismiss() {
    saveChoice(choiceKey,'later');
    setDeferred(accountId);
  }

  async function toggle() {
    if (!publicKey || !registration || !accountId || !supported() || updating.current) return;
    updating.current = true;
    setBusy(true);
    setError('');
    try {
      if (enabled) {
        const subscription = await registration.pushManager.getSubscription();
        await unsubscribe(registration);
        setEnabled(false);
        saveChoice(deviceOwner,'');
        dismiss();
        if (subscription) await api(subscriptionUrl,requestBody('DELETE',{endpoint:subscription.endpoint}));
        return;
      }
      // Begin the subscription, including the browser's permission prompt, directly in the click handler.
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly:true,applicationServerKey:publicKey,
      });
      setPermission(Notification.permission);
      try {
        if (currentOwner.current!==accountId) throw new Error('Sign in to enable device notifications.');
        await api(subscriptionUrl,requestBody('POST',{...subscription.toJSON(),city:homeCity}));
        if (currentOwner.current!==accountId) throw new Error('Sign in to enable device notifications.');
      } catch (cause) {
        await subscription.unsubscribe().catch(()=>false);
        throw cause;
      }
      saveChoice(deviceOwner,accountId);
      setEnabled(true);
    } catch (cause) {
      setPermission(Notification.permission);
      if (cause instanceof DOMException && cause.name==='NotAllowedError') dismiss();
      else setError(cause instanceof Error ? cause.message : 'Could not update device notifications.');
    } finally {
      updating.current = false;
      setBusy(false);
      refresh(value=>value+1);
    }
  }

  const available = Boolean(publicKey && registration && permission && permission!=='denied');
  const iphoneBrowser = typeof navigator!=='undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent) && !permission;
  const message = !publicKey ? 'Device notifications are unavailable in this workspace.' : permission==='denied'
    ? 'Allow notifications for Outsyd in your browser or device settings.' : iphoneBrowser
    ? 'Add Outsyd to your Home Screen, then open it and enable device notifications there.'
    : !permission ? 'Device notifications are unavailable in this browser.' : '';
  const showPrompt = available && (permission==='default' || Boolean(error)) && eligible && !loading &&
    (pathname==='/' || pathname==='/profile') && deferred!==accountId && !getChoice(choiceKey);

  return <DeviceContext.Provider value={{enabled,busy,available,message,error,toggle:()=>void toggle()}}>
    {children}
    {showPrompt && <Sheet label="Get Outsyd notifications" close={dismiss}>
      <p className="muted">Get ticket and event updates on this device, including on your lock screen when your device allows it.</p>
      {error && <p role="alert" className="danger">{error}</p>}
      <div className="ticket-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Not now</button>
        <button type="button" className="button primary" disabled={busy} onClick={()=>void toggle()}>Allow notifications</button>
      </div>
    </Sheet>}
  </DeviceContext.Provider>;
}

export function DeviceNotificationSettings() {
  const push = useContext(DeviceContext);
  if (!push) return null;
  return <>
    <label className="settings-row"><span>Notifications on this device</span>
      <input type="checkbox" checked={push.enabled} onChange={push.toggle} disabled={!push.available || push.busy}/>
    </label>
    {push.message && <p className="muted settings-hint">{push.message}</p>}
    {push.error && <p role="alert" className="danger settings-hint">{push.error}</p>}
  </>;
}
