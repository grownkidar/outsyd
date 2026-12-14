'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';
import type {MemberSettings,Preferences} from '@/lib/activity';
import type {useAccount} from './account';

type SettingsApi = ReturnType<typeof useAccount>['api'];
type Scope = {
  active:boolean;
  confirmed:MemberSettings|null;
  pending:Partial<Preferences>;
  inFlight:Partial<Preferences>;
  read:AbortController|null;
  saving:boolean;
  revision:number;
  error:string;
};
type SettingsView = {scope:Scope;value:MemberSettings|null;saving:boolean;error:string};
const settingsUrl = '/api/activity?view=settings';

export function useMemberPreferences(owner:string|undefined,api:SettingsApi,refreshActivity:()=>void) {
  const scope = useMemo<Scope>(()=>({
    active:true,confirmed:null,pending:{},inFlight:{},read:null,saving:false,revision:0,error:'',
  }),[owner]);
  const [view,setView] = useState<SettingsView|null>(null);

  useEffect(()=>{
    scope.active = true;
    return ()=>{
      scope.active = false;
      scope.read?.abort();
      scope.read = null;
    };
  },[scope]);

  const publish = useCallback(()=>{
    if (!scope.active) return;
    const value = scope.confirmed && {...scope.confirmed,preferences:{...scope.confirmed.preferences,...scope.inFlight,...scope.pending}};
    setView({scope,value,saving:scope.saving,error:scope.error});
  },[scope]);

  const load = useCallback(()=>{
    if (!owner || scope.read || scope.saving) return;
    const controller = new AbortController();
    const revision = scope.revision;
    scope.read = controller;
    scope.error = '';
    publish();
    void api<MemberSettings>(settingsUrl,{signal:controller.signal}).then((data)=>{
      if (!controller.signal.aborted && revision === scope.revision) {
        scope.confirmed = data;
        publish();
      }
    }).catch((cause:unknown)=>{
      if (!controller.signal.aborted && revision === scope.revision) {
        scope.error = cause instanceof Error ? cause.message : 'Could not load preferences.';
        publish();
      }
    }).finally(()=>{
      if (scope.read === controller) scope.read = null;
    });
  },[api,owner,publish,scope]);

  const replace = useCallback((data:MemberSettings)=>{
    if (!scope.active) return;
    scope.revision++;
    scope.confirmed = data;
    scope.pending = {};
    scope.inFlight = {};
    scope.error = '';
    publish();
  },[publish,scope]);

  const change = useCallback((key:keyof Preferences,value:boolean)=>{
    if (!owner || !scope.active || !scope.confirmed || scope.confirmed.deactivated) return;
    scope.revision++;
    scope.error = '';
    scope.pending[key] = value;
    const shouldStart = !scope.saving;
    scope.saving = true;
    publish();
    if (!shouldStart) return;

    async function savePending() {
      let changed = false;
      while (scope.active && Object.keys(scope.pending).length) {
        const changes = scope.pending;
        scope.pending = {};
        scope.inFlight = changes;
        try {
          scope.confirmed = await api<MemberSettings>(settingsUrl,{
            method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preferences',value:changes}),
          });
          changed = true;
        } catch (cause) {
          scope.error = cause instanceof Error ? cause.message : 'Could not save preferences. Try the change again.';
        }
        scope.inFlight = {};
        publish();
      }
      scope.saving = false;
      publish();
      if (changed && scope.active) refreshActivity();
    }
    void savePending();
  },[api,owner,publish,refreshActivity,scope]);

  const current = view?.scope === scope ? view : null;
  return {value:current?.value ?? null,saving:current?.saving ?? false,error:current?.error ?? '',load,change,replace};
}
