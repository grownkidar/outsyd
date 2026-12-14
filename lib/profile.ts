export const profileGenders = ['male','female','nonbinary'] as const;
type ProfileGender = typeof profileGenders[number];

export type Profile = {
  fullName: string;
  username: string;
  phone: string;
  address: string;
  city: string;
  dateOfBirth: string | null;
  gender: '' | ProfileGender | 'prefer-not-to-say';
  interests: string[];
  avatar: string | null;
};

export const emptyProfile: Profile = {
  fullName: '', username: '', phone: '', address: '', city: '', dateOfBirth: null, gender: '', interests: [], avatar: null,
};

export const usernamePattern = /^[a-z0-9_]{3,24}$/;
export const normalizeUsername = (value:string) => value.trim().replace(/^@/,'').toLowerCase();

export const eventInterests = ['Music', 'Nightlife', 'Culture', 'Tech', 'Fitness'] as const;

export function latestBirthDate() {
  return new Date(Date.now() + 3600000).toISOString().slice(0,10);
}

export function validBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > latestBirthDate()) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export function profileComplete(profile: Profile | null | undefined) {
  return Boolean(profile?.fullName.trim() && usernamePattern.test(profile.username) && /^\+[1-9]\d{7,14}$/.test(profile.phone)
    && profile.address.trim() && profile.city.trim()
    && profile.dateOfBirth && validBirthDate(profile.dateOfBirth)
    && profileGenders.some((gender)=>gender === profile.gender));
}
