'use client';

import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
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

export async function captureDeviceAlerts(accountId?:string) {
  if (!accountId || getChoice(deviceOwner)!==accountId) return;
  const registration = await currentRegistration();
  if (!registration) return;
  const alerts = await registration.getNotifications();
  return () => {
    if (getChoice(deviceOwner)!==accountId) return;
    for (const alert of alerts) alert.close();
  };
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

type BoundDevice = {enabled:boolean;id:string|null};
type NotificationDevice = {id:string;label:string;lastSeen:string};
type Controls = {deviceId?:string;busy:boolean;available:boolean;message:string;error:string;toggle:()=>void;remove:(id:string)=>Promise<void>};
const DeviceContext = createContext<Controls|null>(null);

export function DeviceNotifications({children}:{children:ReactNode}) {
  const {ready,accountId,profile,api} = useAccount();
  const {homeCity,deactivated,loading} = useActivity();
  const pathname = usePathname();
  const [config,setConfig] = useState<{owner:string;publicKey:string|null}>();
  const [permission,setPermission] = useState<NotificationPermission>();
  const [worker,setWorker] = useState<{owner:string;registration:ServiceWorkerRegistration}>();
  const [bound,setBound] = useState<{owner:string;id:string}>();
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
  const deviceId = bound?.owner===accountId ? bound?.id : undefined;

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
        setBound(undefined);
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
      if (subscription && Notification.permission==='granted') {
        const device = await api<BoundDevice>(subscriptionUrl,requestBody('POST',{...subscription.toJSON(),city:homeCity}));
        if (cancelled || updating.current) return;
        if (device.id) setBound({owner:accountId,id:device.id});
        else {
          setBound(undefined);
          saveChoice(deviceOwner,'');
          await unsubscribe(active);
        }
      } else {
        setBound(undefined);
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

  async function clearCurrentDevice() {
    setBound(undefined);
    saveChoice(deviceOwner,'');
    dismiss();
    await unsubscribe(registration).catch(()=>{});
  }

  async function remove(id:string) {
    if (id!==deviceId) {
      await api(subscriptionUrl,requestBody('DELETE',{id}));
      return;
    }
    if (updating.current) throw new Error('Wait for the current notification update to finish.');
    updating.current = true;
    setBusy(true);
    try {
      await api(subscriptionUrl,requestBody('DELETE',{id}));
      if (currentOwner.current===accountId) await clearCurrentDevice();
    } finally {
      updating.current = false;
      setBusy(false);
      refresh(value=>value+1);
    }
  }

  async function toggle() {
    if (!publicKey || !registration || !accountId || !supported() || updating.current) return;
    updating.current = true;
    setBusy(true);
    setError('');
    try {
      if (deviceId) {
        await api(subscriptionUrl,requestBody('DELETE',{id:deviceId}));
        if (currentOwner.current===accountId) await clearCurrentDevice();
        return;
      }
      // Begin the subscription, including the browser's permission prompt, directly in the click handler.
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly:true,applicationServerKey:publicKey,
      });
      setPermission(Notification.permission);
      try {
        if (currentOwner.current!==accountId) throw new Error('Sign in to enable device notifications.');
        const device = await api<BoundDevice>(subscriptionUrl,requestBody('POST',{...subscription.toJSON(),city:homeCity,enable:true}));
        if (currentOwner.current!==accountId) throw new Error('Sign in to enable device notifications.');
        if (!device.id) throw new Error('Could not enable notifications for this device.');
        saveChoice(deviceOwner,accountId);
        setBound({owner:accountId,id:device.id});
      } catch (cause) {
        await subscription.unsubscribe().catch(()=>false);
        throw cause;
      }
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
    (pathname===appHomePath || pathname==='/profile') && deferred!==accountId && !getChoice(choiceKey);

  return <DeviceContext.Provider value={{deviceId,busy,available,message,error,toggle:()=>void toggle(),remove}}>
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
  const {accountId} = useAccount();
  const [manage,setManage] = useState(false);
  if (!push) return null;
  return <>
    <label className="settings-row"><span>Notifications on this device</span>
      <input type="checkbox" checked={Boolean(push.deviceId)} onChange={push.toggle} disabled={!push.available || push.busy}/>
    </label>
    {push.message && <p className="muted settings-hint">{push.message}</p>}
    {push.error && <p role="alert" className="danger settings-hint">{push.error}</p>}
    {accountId && <button className="plain settings-row notification-manage" type="button" onClick={()=>setManage(true)}>
      <span>Manage devices</span><ChevronRight size={17} aria-hidden="true"/>
    </button>}
    {manage && accountId && <NotificationDevices key={accountId} push={push} close={()=>setManage(false)}/>}
  </>;
}

const dateFormat = new Intl.DateTimeFormat('en-NG',{day:'numeric',month:'short',year:'numeric'});

function NotificationDevices({push,close}:{push:Controls;close:()=>void}) {
  const {api} = useAccount();
  const [devices,setDevices] = useState<NotificationDevice[]>();
  const [removing,setRemoving] = useState('');
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);

  useEffect(()=>{
    const controller = new AbortController();
    void api<{devices:NotificationDevice[]}>(subscriptionUrl+'?view=devices',{signal:controller.signal}).then(({devices})=>{
      if (!controller.signal.aborted) setDevices(devices);
    }).catch((cause)=>{
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load notification devices.');
    });
    return ()=>controller.abort();
  },[api,retry]);

  async function turnOff(device:NotificationDevice) {
    setRemoving(device.id);
    setError('');
    setStatus('');
    try {
      await push.remove(device.id);
      setDevices(current=>current?.filter(entry=>entry.id!==device.id));
      setStatus(`Notifications turned off for ${device.label}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not turn off device notifications.');
    } finally { setRemoving(''); }
  }

  return <Sheet label="Manage notification devices" close={close}>
    {!devices && !error && <p className="muted" role="status">Loading devices…</p>}
    {devices?.length===0 && <p className="muted">No devices receive notifications in this workspace.</p>}
    {devices && devices.length>0 && <ul className="notification-device-list">
      {devices.map(device=><li key={device.id} className="settings-row">
        <div><strong>{device.label}</strong>{push.deviceId===device.id && <span className="muted"> · This device</span>}
          <small className="muted">Last seen <time dateTime={device.lastSeen}>{dateFormat.format(new Date(device.lastSeen))}</time></small>
        </div>
        <button type="button" className="button secondary" disabled={Boolean(removing) || push.busy}
          aria-label={`Turn off notifications for ${device.label}`} onClick={()=>void turnOff(device)}>
          {removing===device.id ? 'Turning off…' : 'Turn off'}
        </button>
      </li>)}
    </ul>}
    {error && <p className="danger" role="alert">{error}</p>}
    {error && !devices && <button className="button secondary" type="button" onClick={()=>{setError('');setRetry(value=>value+1);}}>Try again</button>}
    {status && <p className="muted" role="status">{status}</p>}
  </Sheet>;
}
