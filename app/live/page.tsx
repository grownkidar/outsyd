import { redirect } from 'next/navigation';
import { browserLandingPath } from '@/lib/browser-landing';

export default function LiveLandingPage() {
  redirect(browserLandingPath);
}
