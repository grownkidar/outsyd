import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import { AccountProvider } from './account';
import { AppAccess } from './app-access';
import { ActivityProvider } from './activity';
import { DesktopSupportFooter } from './support-links';
import { PortraitOrientation } from './portrait-orientation';
import { MobileSplash,initializeMobileSplash } from './mobile-splash';
import { MaintenanceGate } from './maintenance-gate';
import { DeviceNotifications } from './device-notifications';
import './style.css';
import './storefront.css';

const clashDisplay = localFont({
  src: './fonts/ClashDisplay-Variable.woff2',
  variable: '--font-clash-display',
  weight: '200 700',
  display: 'swap',
  adjustFontFallback: false,
});

const generalSans = localFont({
  src: './fonts/GeneralSans-Variable.woff2',
  variable: '--font-general-sans',
  weight: '200 700',
  display: 'swap',
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: 'Outsyd | Go outside. Have fun.',
  description: 'Discover music, nightlife and culture. Find events and get tickets with Outsyd.',
  appleWebApp: {capable:true,title:'Outsyd'},
  icons: {icon:'/pwa/icon-192.png',apple:'/pwa/icon-192.png'},
};

export const viewport: Viewport = { viewportFit: 'cover' };

const initializeTheme = "(()=>{let t;try{t=localStorage.getItem('outsyd:theme')}catch{}document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'})()";

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get('x-outsyd-nonce') ?? undefined;
  return <html lang="en" className={`${clashDisplay.variable} ${generalSans.variable}`} suppressHydrationWarning>
    <head><script nonce={nonce} dangerouslySetInnerHTML={{__html:initializeTheme+ ';' + initializeMobileSplash}}/></head>
    <body>
      <MobileSplash/>
      <div id="outsyd-content">
        <AccountProvider appId={process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim()}>
          <ActivityProvider><MaintenanceGate><DeviceNotifications><AppAccess>{children}</AppAccess><DesktopSupportFooter/></DeviceNotifications></MaintenanceGate></ActivityProvider>
        </AccountProvider>
      </div>
      <PortraitOrientation/>
    </body>
  </html>;
}
