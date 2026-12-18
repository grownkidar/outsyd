import type { Metadata } from 'next';
import { connection } from 'next/server';
import { paystackTestMode } from '@/lib/server/mode';
import { ProfilePage } from './profile-page';

export const metadata: Metadata = { title:'Profile | Outsyd' };

export default async function Page() {
  await connection();
  return <ProfilePage beta={paystackTestMode()}/>;
}
