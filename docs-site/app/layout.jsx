import { headers } from 'next/headers';
import { DocsShell } from '../components/docs-shell.jsx';
import { appOrigin,getCatalog,siteOrigin } from '../lib/server.mjs';
import { publicNavigation } from '../lib/publication.mjs';
import './styles.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  metadataBase: siteOrigin ? new URL(siteOrigin) : undefined,
  title:{default:'Outsyd Docs',template:'%s | Outsyd Docs'},
  description:'Documentation for discovering events, buying tickets, and managing events on Outsyd.',
  icons:{icon:'/brand/icon-192.png',apple:'/brand/icon-192.png'},
  robots:siteOrigin ? {index:true,follow:true} : {index:false,follow:false},
};

const themeScript = "try{const theme=localStorage.getItem('outsyd-docs:theme');if(theme==='dark'||theme==='light')document.documentElement.dataset.theme=theme}catch{}";

export default async function Layout({children}) {
  const [{pages},requestHeaders] = await Promise.all([getCatalog(),headers()]);
  const nonce = requestHeaders.get('x-outsyd-nonce') ?? undefined;
  return <html lang="en" suppressHydrationWarning>
    <head><script nonce={nonce} dangerouslySetInnerHTML={{__html:themeScript}}/></head>
    <body><DocsShell navigation={publicNavigation(pages)} appOrigin={appOrigin}>{children}</DocsShell></body>
  </html>;
}
