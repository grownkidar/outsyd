import { cookies } from 'next/headers';
import { homeSessionCookie } from '@/lib/home-session';
import { paystackTestMode } from '@/lib/server/mode';
import { storefrontCatalog } from '@/lib/server/storefront-catalog';
import { Storefront } from '../storefront';

export default async function Home({searchParams}: {searchParams:Promise<{profile?:string|string[]}>}) {
  const {profile} = await searchParams;
  const sessionHint = (await cookies()).get(homeSessionCookie)?.value === '1';
  return <Storefront catalog={storefrontCatalog()} promptForProfile={profile==='1'} initialMemberLayout={sessionHint} beta={paystackTestMode()}/>;
}
