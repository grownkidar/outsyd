import type { Metadata } from 'next';
import { ProfilePage } from './profile-page';

export const metadata: Metadata = { title:'Profile | Outsyd' };

export default function Page() { return <ProfilePage/>; }
