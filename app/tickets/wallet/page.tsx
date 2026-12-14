import type { Metadata } from 'next';
import { PageAccess } from '../../page-access';
import { WorkspacePage } from '../../workspace-page';
import { WalletTickets } from './wallet-tickets';

export const metadata:Metadata = {title:'Wallet tickets | Outsyd',robots:{index:false,follow:false}};

export default function Page() {
  return <WorkspacePage page="tickets" title="Wallet tickets" backHref="/tickets" backLabel="My tickets">
    <PageAccess page="tickets" returnPath="/tickets/wallet"><WalletTickets/></PageAccess>
  </WorkspacePage>;
}
