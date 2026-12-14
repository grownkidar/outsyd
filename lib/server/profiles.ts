import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { emptyProfile, eventInterests, normalizeUsername, profileComplete, profileGenders, usernamePattern, validBirthDate, type Profile } from '@/lib/profile';
import { db, RequestError } from './db';
import { localDb } from './local-db';
import { hasHostedDatabase, localTestingEnabled } from './mode';

export const profileFields = z.object({
  fullName: z.string().trim().min(2, 'Enter your name.').max(120),
  username: z.string().transform(normalizeUsername).refine((value) => usernamePattern.test(value),'Use 3–24 letters, numbers or underscores for your username.'),
  phone: z.string().transform((value) => value.replace(/[\s().-]/g, ''))
    .transform((value) => /^0\d{10}$/.test(value) ? '+234' + value.slice(1) : value)
    .refine((value) => /^\+[1-9]\d{7,14}$/.test(value), 'Enter a Nigerian number or an international number with the country code.'),
  address: z.string().trim().min(1,'Enter your address.').max(240),
  city: z.string().trim().min(1,'Enter your city.').max(100),
  dateOfBirth: z.string({error:'Enter a valid date of birth.'}).refine(validBirthDate,'Enter a valid date of birth.'),
  gender: z.enum(profileGenders,{error:'Select your gender.'}),
  interests: z.array(z.enum(eventInterests)).max(eventInterests.length).default([]).transform((list) => [...new Set(list)]),
});
type Details = z.infer<typeof profileFields>;
type ProfileRow = { details: Partial<Omit<Profile,'avatar'>> | string; avatar: string | null };
const avatarBucket = 'outsyd-avatars';

function unpack(row: ProfileRow | undefined | null): Profile | null {
  if (!row) return null;
  const details = typeof row.details === 'string' ? JSON.parse(row.details) as Partial<Omit<Profile,'avatar'>> : row.details;
  return { ...emptyProfile, ...details, avatar: row.avatar };
}

async function withAvatarUrl(profile: Profile | null) {
  if (!profile?.avatar?.startsWith('storage:')) return profile;
  const object = profile.avatar.slice('storage:'.length);
  const {data,error} = await db().storage.from(avatarBucket).createSignedUrl(object,86400);
  if (error) console.error('Outsyd could not sign a profile image.');
  return {...profile,avatar:data?.signedUrl ?? null};
}

export async function getProfile(did:string,{includeAvatar=true}:{includeAvatar?:boolean} = {}) {
  if (localTestingEnabled()) return unpack(localDb().prepare('select details, avatar from profiles where privy_did = ?').get(did) as ProfileRow | undefined);
  if (!hasHostedDatabase()) return null;
  const { data, error } = await db().from('profiles').select('details,avatar').eq('privy_did',did).maybeSingle();
  if (error) throw error;
  const profile = unpack(data as ProfileRow | null);
  return includeAvatar ? withAvatarUrl(profile) : profile;
}

export async function requireCompletedProfile(did: string) {
  const profile = await getProfile(did);
  if (!profileComplete(profile)) throw new RequestError('Complete your required personal details in Profile first.',409);
  return profile;
}

export async function saveProfile(did: string, details: Details) {
  if (localTestingEnabled()) {
    const project = localDb();
    const used = project.prepare("select 1 from profiles where json_extract(details,'$.username')=? and privy_did<>?").get(details.username,did);
    if (used) throw new RequestError('That username is already taken.',409);
    const row = project.prepare(`insert into profiles (privy_did, details) values (?,?)
      on conflict(privy_did) do update set details=excluded.details returning details, avatar`).get(did,JSON.stringify(details));
    return unpack(row as ProfileRow);
  }
  if (!hasHostedDatabase()) throw new RequestError('Profile storage is currently unavailable.',503);
  const { data, error } = await db().from('profiles').upsert({ privy_did:did, details, updated_at:new Date().toISOString() })
    .select('details,avatar').single();
  if (error?.code === '23505') throw new RequestError('That username is already taken.',409);
  if (error) throw error;
  return withAvatarUrl(unpack(data as ProfileRow));
}

export async function saveAvatar(did: string, image: Buffer | null) {
  await requireCompletedProfile(did);
  if (localTestingEnabled()) {
    const avatar = image ? 'data:image/webp;base64,' + image.toString('base64') : null;
    const row = localDb().prepare('update profiles set avatar=? where privy_did=? returning details,avatar').get(avatar,did);
    return unpack(row as ProfileRow);
  }
  const project = db();
  const storage = project.storage.from(avatarBucket);
  const {data:before,error:readError} = await project.from('profiles').select('avatar,updated_at').eq('privy_did',did).single();
  if (readError) throw readError;
  const object = image ? createHash('sha256').update(did).digest('hex')+'/'+randomUUID()+'.webp' : null;
  if (object && image) {
    const {error} = await storage.upload(object,image,{contentType:'image/webp',upsert:false});
    if (error) throw error;
  }
  const update = project.from('profiles').update({avatar:object ? 'storage:'+object : null,updated_at:new Date().toISOString()})
    .eq('privy_did',did);
  const {data,error} = await update.eq('updated_at',before.updated_at).select('details,avatar').maybeSingle();
  if (error) throw error;
  if (!data) {
    if (object) await storage.remove([object]);
    throw new RequestError('Your profile photo changed. Please try again.',409);
  }
  if (typeof before.avatar === 'string' && before.avatar.startsWith('storage:')) {
    const {error} = await storage.remove([before.avatar.slice('storage:'.length)]);
    if (error) console.error('Outsyd could not clean up a replaced profile image.');
  }
  return withAvatarUrl(unpack(data as ProfileRow));
}
