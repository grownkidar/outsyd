import type { Metadata } from 'next';
import { paystackTestMode } from '@/lib/server/mode';
import { safeReturnPath } from '../return-path';
import { SignInPage } from './sign-in-page';

export const metadata: Metadata = {title:'Sign in | Outsyd'};

export default async function Page({searchParams}: {searchParams:Promise<{next?:string|string[]}>}) {
  const {next} = await searchParams;
  return <SignInPage returnTo={safeReturnPath(typeof next === 'string' ? next : undefined)} beta={paystackTestMode()}/>;
}
