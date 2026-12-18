import type { Metadata } from 'next';
import { paystackTestMode } from '@/lib/server/mode';
import { safeReturnPath } from '../return-path';
import { OnboardingPage } from './onboarding-page';

export const metadata: Metadata = {title:'Finish setting up your account | Outsyd'};

export default async function Page({searchParams}: {searchParams:Promise<{next?:string|string[]}>}) {
  const {next} = await searchParams;
  return <OnboardingPage returnTo={safeReturnPath(typeof next === 'string' ? next : undefined)} beta={paystackTestMode()}/>;
}
