import { redirect } from 'next/navigation';
import { browserLandingPath } from '@/lib/browser-landing';

export default function BetaLandingPage() {
  redirect(browserLandingPath);
}
