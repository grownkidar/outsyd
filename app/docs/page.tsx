import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { docsUrl } from '@/lib/help';

export default async function DocsPage() {
  const host = (await headers()).get('host') ?? '';
  const hostname = host.startsWith('[') ? host.slice(0,host.indexOf(']')+1) : host.split(':')[0];
  redirect(docsUrl('/',hostname));
}
