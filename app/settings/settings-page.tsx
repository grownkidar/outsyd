'use client';

import { PageSkeleton } from '../page-skeleton';

import { usePrivy } from '@privy-io/react-auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect,useState } from 'react';
import { ChevronRight, Package } from 'lucide-react';
import { appHomePath } from '@/lib/browser-landing';
import type { Preferences } from '@/lib/activity';
import { useAccount } from '../account';
import { useActivity } from '../activity';
import { DeviceNotificationSettings } from '../device-notifications';
import { Sheet } from '../sheet';
import { setThemePreference, useThemePreference, type ThemePreference } from '../theme';

const notifications = [
  ['notificationSound','Notification sounds'],['eventNews','New events'],['eventEnded','Events that ended'],['payments','Payments'],['tickets','Ticket updates'],['collectibles','Collectible offers'],
] as const;
const eventOptions = [['localEventsOnly','Notify me about events in my city'],['interestsOnly','Notify me about events matching my interests']] as const;

export function SettingsPage() {
  const activity = useActivity();
  const {value:settings,saving,error:settingsError,load,change} = activity.settings;
  const {profile,retryProfile} = useAccount();
  const {logout} = usePrivy();
  const router = useRouter();
  const theme = useThemePreference();
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [error,setError] = useState('');
  useEffect(load,[load]);
  async function save(work:()=>Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your settings.'); }
    finally { setBusy(false); }
  }
  function preferences(options:readonly (readonly [keyof Preferences,string])[]) {
    return options.map(([key,label])=><label key={key} className="settings-row"><span>{label}</span>
      <input type="checkbox" checked={settings?.preferences[key] ?? activity.preferences[key]}
        onChange={(event)=>change(key,event.currentTarget.checked)} disabled={!settings || busy}/>
    </label>);
  }
  const failure = error && <p role="alert" className="danger">{error}</p>;
  if (settings?.deactivated ?? activity.deactivated) return <section className="profile-panel stack">
    <h2>Account deactivated</h2><p>Your account is paused. Reactivate it to access your tickets and profile.</p>
    <div className="ticket-actions">
      <button className="button primary" disabled={busy} onClick={()=>save(async()=>{
        await activity.update({action:'reactivate'});
        retryProfile();
        router.replace(appHomePath);
      })}>Reactivate account</button>
      <button className="button secondary danger-action" disabled={busy} onClick={()=>save(async()=>{
        await logout();
        router.replace('/sign-in');
      })}>Sign out</button>
    </div>{failure}
  </section>;
  return <div className="settings-stack">
    <section className="profile-panel" aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Appearance</h2>
      <label className="settings-row"><span>Theme on this device</span><select value={theme}
        onChange={(event)=>setThemePreference(event.currentTarget.value as ThemePreference)}>
        <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
      </select></label>
    </section>
    <section className="profile-panel" aria-labelledby="notification-settings">
      <h2 id="notification-settings">Notifications</h2>{preferences(notifications)}<DeviceNotificationSettings/>
    </section>
    <section className="profile-panel" aria-labelledby="event-settings">
      <h2 id="event-settings">Event preferences</h2>{preferences(eventOptions)}
      {settings?.preferences.interestsOnly && !profile?.interests.length && <p className="muted settings-hint">Add event interests in Profile to get matching notifications.</p>}
    </section>
    {activity.canFulfill && <Link className="profile-panel account-method" href="/fulfillment">
      <Package size={20} aria-hidden="true"/> Collectible fulfillment <ChevronRight size={17} aria-hidden="true"/>
    </Link>}
    {settingsError && <div className="notice stack"><p role="alert">{settingsError}</p>
      {!settings && <button type="button" className="plain" onClick={load}>Try again</button>}</div>}
    {!settings && !settingsError && <PageSkeleton variant="settings"/>}
    {saving && <p role="status" className="visually-hidden">Saving preferences…</p>}
    {failure}
    <section className="profile-panel stack"><h2>Account</h2>
      <button type="button" className="plain danger-action" disabled={busy || saving || !settings} onClick={()=>setConfirm(true)}>Deactivate account</button>
    </section>
    {confirm && <Sheet label="Deactivate account?" close={()=>{ if (!busy) setConfirm(false); }}>
      <p>Your profile and tickets will be paused. Sign in and select Reactivate account to restore access.</p>
      {failure}
      <div className="ticket-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={()=>setConfirm(false)}>Cancel</button>
        <button type="button" className="button secondary danger-action" disabled={busy} onClick={()=>save(async()=>{
          await activity.update({action:'deactivate'});
          setConfirm(false);
        })}>{busy ? 'Deactivating…' : 'Deactivate account'}</button>
      </div>
    </Sheet>}
  </div>;
}
