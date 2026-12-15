'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { emptyActivity, type Activity, type MemberSettings, type Preferences } from '@/lib/activity';
import { useAccount } from './account';
import { useMemberPreferences } from './member-preferences';
import { useNotificationSound } from './notification-sound';

type Update = {action:'read'|'deactivate'|'reactivate'} | {action:'view-ticket';id:string}
  | {action:'respond';id:string;status:'accepted'|'rejected'};
type State = {owner:string;data:Activity;error:string};
type PreferenceControls = {value:MemberSettings|null;saving:boolean;error:string;load:()=>void;change:(key:keyof Preferences,value:boolean)=>void};
type Context = Activity & {loading:boolean;error:string;refresh:()=>void;update:(change:Update)=>Promise<void>;settings:PreferenceControls};

const ActivityContext = createContext<Context>({
  ...emptyActivity,loading:false,error:'',refresh:()=>{},update:async()=>{},
  settings:{value:null,saving:false,error:'',load:()=>{},change:()=>{}},
});

export function useActivity() { return useContext(ActivityContext); }

export function ActivityProvider({children}:{children:ReactNode}) {
  const {accountId,api} = useAccount();
  const [state,setState] = useState<State | null>(null);
  const [reload,setReload] = useState(0);
  const version = useRef(0);
  const writes = useRef(0);
  const refresh = useCallback(()=>setReload((value)=>value+1),[]);
  const {replace:replaceSettings,...settings} = useMemberPreferences(accountId,api,refresh);
  const current = state?.owner === accountId ? state : null;
  const sound = settings.value?.preferences.notificationSound ?? current?.data.preferences.notificationSound ?? true;
  useNotificationSound(accountId,current && !current.error && !current.data.deactivated ? current.data.notifications : undefined,sound);

  useEffect(()=>{
    if (!accountId) { setState(null); return; }
    const controller = new AbortController();
    let inFlight = false;
    async function load(owner:string) {
      if (inFlight || writes.current || controller.signal.aborted) return;
      inFlight = true;
      const started = version.current;
      try {
        const data = await api<Activity>('/api/activity',{signal:controller.signal});
        if (!controller.signal.aborted && started === version.current) setState({owner,data,error:''});
      } catch (cause) {
        if (!controller.signal.aborted && started === version.current) {
          const error = cause instanceof Error ? cause.message : 'Could not load account activity.';
          setState((previous)=>({owner,data:previous?.owner === owner ? previous.data : emptyActivity,error}));
        }
      } finally { inFlight = false; }
    }
    const run = () => void load(accountId);
    run();
    const timer = window.setInterval(run,15000);
    window.addEventListener('focus',run);
    return ()=>{
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus',run);
    };
  },[api,accountId,reload]);

  const update = useCallback(async (change:Update)=>{
    if (!accountId) throw new Error('Sign in to continue.');
    const started = ++version.current;
    writes.current++;
    try {
      const options = {
        method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(change),
      };
      if (change.action === 'deactivate' || change.action === 'reactivate') {
        const snapshot = await api<MemberSettings>('/api/activity?view=settings',options);
        if (started === version.current) {
          replaceSettings(snapshot);
          setState({owner:accountId,data:{...emptyActivity,...snapshot},error:''});
        }
      } else {
        const data = await api<Activity>('/api/activity',options);
        if (started === version.current) setState({owner:accountId,data,error:''});
      }
    } finally {
      writes.current--;
      refresh();
    }
  },[accountId,api,refresh,replaceSettings]);

  return <ActivityContext.Provider value={{
    ...current?.data ?? emptyActivity,loading:Boolean(accountId) && !current,error:current?.error ?? '',refresh,update,settings,
  }}>{children}</ActivityContext.Provider>;
}
