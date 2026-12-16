import 'server-only';
import { preferenceDefaults, type MemberSettings, type Preferences } from '@/lib/activity';
import { db, RequestError } from './db';
import { localDb } from './local-db';
import { hasHostedDatabase, localTestingEnabled,paystackTestMode } from './mode';

type SettingsRow = {preferences:Partial<Preferences> | string;read_through:string | null;deactivated_at:string | null};
type HostedSettings = SettingsRow & {test_read_through:string|null;test_deactivated_at:string|null};
const settingsFields = 'preferences,read_through,deactivated_at';

function settingsFromRow(row:SettingsRow|null) {
  const stored = typeof row?.preferences === 'string' ? JSON.parse(row.preferences) as Partial<Preferences> : row?.preferences;
  return {preferences:{...preferenceDefaults,...stored},readThrough:row?.read_through ?? null,deactivated:row?.deactivated_at != null};
}

export async function readMemberSettings(did: string) {
  let row: SettingsRow | null = null;
  if (localTestingEnabled()) {
    row = (localDb().prepare('select * from member_settings where privy_did=?').get(did) as SettingsRow | undefined) ?? null;
  } else if (hasHostedDatabase()) {
    const {data,error} = await db().from('member_settings').select(settingsFields+',test_read_through,test_deactivated_at').eq('privy_did',did).maybeSingle();
    if (error) throw error;
    const stored = data as HostedSettings|null;
    row = stored && paystackTestMode() ? {...stored,read_through:stored.test_read_through,deactivated_at:stored.test_deactivated_at} : stored;
  }
  return settingsFromRow(row);
}

export async function saveMemberPreferences(did:string, value:Partial<Preferences>):Promise<MemberSettings> {
  let stored:Partial<Preferences> | null;
  if (localTestingEnabled()) {
    const row = localDb().prepare(`insert into member_settings (privy_did,preferences) values (?,?)
      on conflict(privy_did) do update set preferences=json_patch(member_settings.preferences,excluded.preferences)
      where member_settings.deactivated_at is null returning preferences`).get(did,JSON.stringify(value));
    stored = typeof row?.preferences === 'string' ? JSON.parse(row.preferences) as Partial<Preferences> : null;
  } else if (hasHostedDatabase()) {
    const {data,error} = await db().rpc('merge_outsyd_member_preferences',{p_did:did,p_preferences:value,p_test:paystackTestMode()});
    if (error) throw error;
    stored = data as Partial<Preferences> | null;
  } else {
    throw new RequestError('Account settings are unavailable.',503);
  }
  if (!stored) throw new RequestError('Reactivate your account in Settings.',403);
  return {preferences:{...preferenceDefaults,...stored},deactivated:false};
}

export async function changeMemberSettings(did:string, change:{action:'read'|'deactivate'|'reactivate'}) {
  const now = new Date().toISOString();
  if (change.action === 'read') await requireActiveMember(did);
  const patch = change.action === 'read' ? {read_through:now}
    : {deactivated_at:change.action === 'deactivate' ? now : null};
  if (localTestingEnabled()) {
    const [column,value] = Object.entries(patch)[0];
    const row = localDb().prepare(`insert into member_settings (privy_did,${column}) values (?,?)
      on conflict(privy_did) do update set ${column}=excluded.${column} returning ${settingsFields}`).get(did,value);
    return settingsFromRow(row as SettingsRow);
  } else if (hasHostedDatabase()) {
    const {data,error} = await db().rpc('outsyd_change_member_state',{p_did:did,p_test:paystackTestMode(),p_action:change.action});
    if (error) throw error;
    if (!data) throw new RequestError('Reactivate your account in Settings.',403);
    return readMemberSettings(did);
  } else {
    throw new RequestError('Account settings are unavailable.',503);
  }
}

export async function requireActiveMember(did:string) {
  if ((await readMemberSettings(did)).deactivated) throw new RequestError('Reactivate your account in Settings.',403);
}
