# Outsyd

Outsyd is an event discovery and ticketing web app. Customers sign in through Privy with email or an Ethereum wallet, pay in NGN with Paystack or in ETH, and receive an ERC-721 ticket in their wallet. The NFT, ownership, and self-contained metadata are recorded on Ethereum. Supabase tracks events, inventory, payment status, and ticket issuance.

## Preview

Use Node.js 24. Run `npm ci`, then `npm run dev`. Open http://localhost:3000. With Supabase credentials absent, the app runs in preview mode with labeled sample events and purchase buttons open event details. The samples and illustrative photographs are separate from live inventory.

## Public Beta release

Use the [Beta release steps](docs/ticketing.md#publish-only-outsyd-beta-on-netlify) to publish the app and [Outsyd Docs](docs-site/README.md) together. The Beta build checks for Test payments, Base Sepolia, and the companion Docs site.

## Book a local test ticket

**Outsyd Test Night** has free Regular, VIP and VVIP test tickets. The local workflow uses your Privy account and issues a real ERC-721 NFT on Anvil, chain ID `31337`. Sample events elsewhere in the catalog remain previews.

1. Set `OUTSYD_LOCAL_TESTING=1` in `.env.local` and omit hosted Supabase credentials for this local environment. Use your public Privy app ID for sign-in.
2. Start [Anvil](https://www.getfoundry.sh/anvil/index.html) in another terminal. Create the local data directory first, then run `anvil --host 127.0.0.1 --port 8545 --chain-id 31337 --accounts 1 --state .outsyd-local/anvil-state.json --state-interval 3 --quiet`. On Windows you can use `npm exec --yes --ignore-scripts --package=@foundry-rs/anvil-win32-amd64 -- anvil` in place of `anvil`.
3. Run `npm run setup:local-chain`, start the website, and sign in. Complete the required personal details in Profile. Link a wallet or choose **Set up ticket wallet**.
4. Open **Outsyd Test Night**, select a ticket type and choose **Claim free test ticket**. Open **My tickets** and expand **View test NFT** for the token ID, contract and transaction hash. For a compatible external wallet, add the local network at `http://127.0.0.1:8545` with chain ID `31337` to inspect ownership on the same computer.
5. Open **Tickets → Collectibles** to respond to the tee and cap offers. The first 20 distinct test accounts with minted tickets qualify. Set `OUTSYD_LOCAL_PROMOTER_DID` to a test Privy account ID if you also want to try the promoter’s fulfillment view.

The local mode stores profiles and test inventory in the ignored `.outsyd-local/` directory. Keep the app and Anvil bound to your local computer. A supplied public Privy JWKS snapshot for this app can be saved as `.outsyd-local/privy-jwks.json` with `appId` and `jwks` fields for offline verification. Refresh the snapshot if Privy rotates its signing keys. The hosted configuration uses the published verification keys or the pinned `PRIVY_VERIFICATION_KEY` when supplied.

## Test sign-in and sign-up

Set `NEXT_PUBLIC_PRIVY_APP_ID` in `.env.local` to the public ID of your Privy app. In the Privy dashboard, enable email and wallet login and allow the local origin you use, for example `http://localhost:3000`. Restart the app after setting the ID. Supabase, Paystack and a deployed ticket contract aren't required for this test.

Open **Sign in**, then choose **Create account** for a new user. Test both the email code and the Ethereum wallet signature with accounts you control. Sign out and use **Sign in** to verify each existing account. An email user can choose **Set up ticket wallet** in their account or during live checkout to create an embedded Ethereum wallet through Privy. See [Privy email login](https://docs.privy.io/authentication/user-authentication/login-methods/email) and [wallet login](https://docs.privy.io/authentication/user-authentication/login-methods/wallet).

Mobile visitors open the full-page sign-in screen after the splash unless Privy restores a session. New accounts go to **Set up your profile** before entering the app. After setup, expand **Profile → Personal information** to see your details, then choose **Edit details** to change them. On desktop, Home and Discover are public. Tickets, Profile and Saved prompt guests to sign up or sign in.

## Connect the services

1. Open the existing [Outsyd Supabase project](https://supabase.com/dashboard/project/hwlvrrrfhoylmpsxbwtl). The app schema is managed by [supabase/migrations](supabase/migrations). Use the project URL and a server secret from the project's API settings to connect another app environment. Apply the migrations in filename order when setting up a separate database.
2. Use `.env.example` as a reference when adding settings to `.env.local`. In Privy, enable email and wallet sign-in, register your local and hosted origins, and copy the app secret into `PRIVY_APP_SECRET`. If pinning the access-token public key instead of using Privy's published keys, paste the PEM as one line using literal `\n` between lines. Enable embedded Ethereum wallets for users who sign in by email.
3. Start on Ethereum Sepolia. Set your Sepolia RPC URL and a receiving Ethereum address that accepts direct payments with transaction data, typically a standard externally owned address. Fund a dedicated NFT minter and a deployment wallet with test ETH. Use `npm run deploy:contract`, then set `NFT_CONTRACT_ADDRESS` from the confirmed deployment output. The contract admin can grant or revoke the minter role. Application runtime needs only the minter key. Keep all private keys and server secrets in server-only environment settings.
4. Set the Paystack **test** secret key and absolute `APP_URL`. Enable card and bank transfer on the merchant account. Register the public HTTPS URL `/api/paystack/webhook` in Paystack and configure the signing secret if your dashboard issues one. Wallet-only attendees enter an email for fiat receipts. Debit card and bank transfers use Paystack's hosted checkout.

A public Test beta can use the same Privy app and Supabase project as Live to preserve sign-ins and shared profiles. Use the same sign-in method after the switch. Events, purchases, ticket history, and payout records are scoped to their workspace. Publish Live listings before switching payment modes. Base Sepolia NFTs stay on Base Sepolia, and a Base Mainnet ticket issuer uses its own contract. Keep the beta labeled as Test and use Paystack test credentials while it is public.
5. Set a random `CRON_SECRET` and configure a scheduler to call `POST /api/worker` with `Authorization: Bearer <CRON_SECRET>` at least once per minute. The worker rechecks submitted payments and creates one NFT transaction at a time. A public HTTPS deployment is needed for provider callbacks. Set the same environment settings in the hosting provider before building.
6. Add published events and their active ticket types in Supabase using the table editor or the examples below. Health-check through a test purchase for each payment method, then verify its matching token ID and owner in Etherscan. Use a separate environment and database for mainnet and live Paystack charges.

### Run the ₦50 payment test

Run `npm run seed:payment-test` to publish **Outsyd Card Payment Test** with 60 Regular tickets at ₦50. The seed sets March 6, 2027 at 7 p.m. WAT by default. Set `OUTSYD_TEST_STARTS_AT` before seeding to choose another date. To attach offers for the first 20 buyers, complete profile setup with the account that will fulfill them, then use its Privy user ID for `OUTSYD_TEST_PROMOTER_DID`. The seed can resume after an interrupted run and preserves previously configured dates and ticket prices.

Open `/events/outsyd-card-payment-test` on the test deployment, select **Regular** and **Debit card**, and continue to Paystack with a test card. Paystack’s ₦100 bank transfer minimum makes that channel unavailable at ₦50. Set a fixed `OUTSYD_TEST_ETH_WEI` before seeding to offer ETH checkout for this test event as well. [Paystack currency minimums](https://paystack.com/docs/api/) · [Paystack test payments](https://paystack.com/docs/v2/developer-tools/integration/test-payments) · [Paystack transfer minimum](https://docs-v2.paystack.com/docs/api/errors/transaction/)

After confirmation, open **Tickets** for the NFT. If the tee and cap campaigns are enabled and you qualify, open **Collectibles** to respond. Add a delivery address under **Profile → Personal information** to try Accept. The promoter can see accepted shipments under **Settings → Collectible fulfillment**. The order and ticket entries remain visible in History after the event.

To publish a separate cap-only checkout test, set `OUTSYD_TEST_PROMOTER_DID` to the account handling the test fulfillment and run `npm run seed:payment-test -- --cap`. The test listing is `/events/outsyd-cap-checkout-test`. A confirmed test card purchase creates the buyer's cap offer. Confirmed transfers remain in the sender's **History** as **Transferred**.

### Launch ticket sales on Base

1. In the Alchemy dashboard, create an app and enable **Base Sepolia** for staging and **Base Mainnet** for production. Copy the app API key into the server-only `ALCHEMY_API_KEY` in `.env.local` or your hosting environment. Set `NEXT_PUBLIC_CHAIN_ID=84532` for staging and `NEXT_PUBLIC_CHAIN_ID=8453` for production before each build. Outsyd builds the corresponding RPC URL from the key. An explicit `ETH_RPC_URL` takes precedence and must point to the same network. Run `node scripts/alchemy-base-balance.mjs` to check your key on Base Mainnet. Use separate staging and production databases so each deployment processes its own issuer queue. [Alchemy API key setup](https://www.alchemy.com/docs/create-an-api-key) · [Base chain IDs](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_chainId)
2. For Base Mainnet, use a separate ignored `.env.mainnet.local` with `NEXT_PUBLIC_CHAIN_ID=8453`, `ALCHEMY_API_KEY`, `DEPLOYER_PRIVATE_KEY`, `NFT_ADMIN_ADDRESS`, and `NFT_MINTER_ADDRESS`. Fund the production deployer and minter with ETH on Base Mainnet. From a terminal with no conflicting exported settings, run `node --env-file=.env.mainnet.local scripts/deploy.mjs`. For Base Sepolia, `npm run deploy:contract` reads `.env.local`. Copy the confirmed contract address into the matching deployment's `NFT_CONTRACT_ADDRESS` and set `NFT_MINTER_PRIVATE_KEY` to the matching minter key. The deployer key stays in the deployment environment file. Set `ETH_TREASURY_ADDRESS` if you accept direct ETH payments.
3. Configure the authenticated mint worker and the Paystack key and webhook for that environment. Publish a listing with an active tier and verify one paid order through mint confirmation. **My tickets** links directly to BaseScan for a Base ticket. The NFT and wallet transfers are visible through BaseScan without an explorer API key. Existing Ethereum tickets retain their Explorer links and require their original network issuer for transfers. [BaseScan](https://basescan.org/) · [Base contract verification guidance](https://docs.base.org/base-chain/security/avoid-malicious-flags)

The `/tickets/wallet` page queries holdings for a linked wallet. Outsyd staff can open **Promoter management → Ticket activity** to review recent tickets, pending mints, pending transfers, and live ownership checks.

On Netlify, the published production deployment runs `mainnet-ticket-schedule` once a minute. Set `NEXT_PUBLIC_CHAIN_ID=8453` for both Builds and Functions. Set `APP_URL` to the production HTTPS origin and supply the live Paystack key, Base Mainnet NFT contract address, funded minter key, and `CRON_SECRET` in the production Functions environment. The schedule hands off to `mainnet-ticket-work` so the worker has time for payment and chain calls. Preview builds stay out of this schedule. Verify the first run in the Netlify Functions logs after publishing. [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)

The temporary live checkout uses real NGN payments through Paystack and issues ticket NFTs on Base Sepolia. See [ticketing deployment notes](docs/ticketing.md) for the local profiles, Netlify settings, and Mainnet cutover.

For another host, run `node scripts/run-mainnet-ticket-worker.mjs` once a minute. In the scheduler's environment, set `OUTSYD_MAINNET_WORKER_ORIGIN` to the production HTTPS origin and `OUTSYD_MAINNET_CRON_SECRET` to that deployment's `CRON_SECRET`.

[Smart contract deployment](https://ethereum.org/developers/docs/smart-contracts/deploying/) · [Alchemy-supported Base endpoints](https://www.alchemy.com/docs/reference/node-supported-chains)

### Receive Paystack payouts

This app uses one Paystack merchant. Card and bank-transfer transactions belong to the Paystack business whose secret key is configured in `PAYSTACK_SECRET_KEY`. Paystack pays live proceeds into the settlement account in that business's dashboard. The ETH checkout instead pays the configured `ETH_TREASURY_ADDRESS`.

Live promoter withdrawals run through **Promoters → Earnings & Payouts**. A ticket payment becomes withdrawable after the worker or **Check Paystack** finds it in a successful settlement. The current minimum for a Live withdrawal is ₦50. A cleared balance is reduced by verified refunds, Outsyd commission and payment processing fees.

Before enabling a promoter's bank destination, an authorized database operator records the legal name in `live_payout_identities` after checking an independent identity source. Record the promoter’s Privy ID, verified legal name and verifier’s Privy ID. The bank result, verified name and Outsyd profile name must match. Keep identity documents and numbers in the authorized verification process. This review is separate from granting Pro access or waiving the badge verification requirement.

Configure `OUTSYD_FINANCE_ADMINS` with the Privy IDs of the people who may review and release live withdrawals. A separate reviewer must handle their own promoter account's requests. Approval rechecks the reserved balance and verified bank account. **Send live bank transfer** submits the transfer to Paystack. The merchant needs a funded Paystack balance and access to Transfers. Confirm the provider status from Finance review when Paystack requires approval. Set `OUTSYD_LIVE_PAYOUT_REQUESTS=0` to pause new requests and sends. [Paystack Transfers](https://paystack.com/docs/transfers/)

1. In your Paystack business dashboard, complete **Compliance** and select **Activate Business**. In Nigeria, a Starter Business uses a personal bank account whose details match the verified owner. A Registered Business uses a corporate bank account whose name matches the registration document. [Business activation](https://support.paystack.com/en/articles/2125506) · [Paystack Nigeria compliance](https://support.paystack.com/en/articles/2123970)
2. Open **Settings → Accounts** and review or change the payout account. Paystack processes eligible payouts on its payout schedule. [Paystack payout instructions](https://support.paystack.com/en/articles/2125314)
3. Switch that business to **Live Mode**. Under **Settings → API Keys & Webhooks**, copy the **Live Secret Key** into `PAYSTACK_SECRET_KEY` in `.env.local` or your deployment's server environment. Set `APP_URL` to the deployment’s HTTPS origin and register its `/api/paystack/webhook` URL in Live Mode. [Paystack API keys and webhooks](https://support.paystack.com/en/articles/2123458)

### Configure the NFT issuer for the ₦50 test

1. Use Sepolia for the test NFT. Set `NEXT_PUBLIC_CHAIN_ID=11155111` and put a Sepolia HTTPS RPC URL in `ETH_RPC_URL`. Fund the deployment wallet and the NFT minter wallet with Sepolia test ETH. [Ethereum’s Sepolia network and faucets](https://ethereum.org/developers/docs/networks/#sepolia)
2. Set `DEPLOYER_PRIVATE_KEY` to the funded deployment wallet's key, `NFT_ADMIN_ADDRESS` to your public admin address, and `NFT_MINTER_ADDRESS` to the minter's public address. Run `npm run deploy:contract`. Copy its `NFT_CONTRACT_ADDRESS` output into the server environment and set `NFT_MINTER_PRIVATE_KEY` to the key for `NFT_MINTER_ADDRESS`. [Ethereum contract deployment](https://ethereum.org/developers/docs/smart-contracts/deploying/)
3. Add the existing Privy app's secret as `PRIVY_APP_SECRET`. Generate a random `CRON_SECRET` and configure a scheduler to send `POST /api/worker` every minute with `Authorization: Bearer <CRON_SECRET>`. Restart the app after changing server settings. The worker verifies payments and mints the ticket into the buyer’s linked wallet.

### Add an event

Register as a promoter on desktop and choose **Free**, **Basic** or **Premium** in **Outsyd Pro**. Free lets you create and publish events with tickets up to ₦2,000 each. Ratings and verification checkmarks are unavailable on Free listings.

Use **Regular**, **VIP** and **VVIP**, with **Table** for nightlife events that offer table bookings. Premium promoters can choose **Add custom tier** in the event editor, enter a name, and set its prices, capacity and sales status. Premium events support up to eight tiers in total, with a different name for each tier. Set `events.max_tickets_per_user` from 1 to 10 to control how many tickets one account can buy across the event’s tiers. A multi-ticket checkout buys one tier and issues a separate NFT for each admission. The ₦50 test event allows four tickets per account. Store NGN prices per ticket in kobo, so ₦20,000 is `2000000`. Set `eth_wei` to a fixed unit price in wei or leave it empty to offer fiat only. Add `ends_at` to enable the post-event notification. Basic and Premium promoters can enable five-star ratings for confirmed ticket buyers.

```sql
with event as (
  insert into public.events
    (slug, title, description, starts_at, venue, city, category, image_url, featured, published)
  values
    ('my-event', 'My Event', 'Details about the event.',
     '2027-06-05T19:00:00+01:00', 'Venue name', 'Lagos', 'Music', '/assets/hero.jpg', true, true)
  returning id
)
insert into public.ticket_types (event_id, name, price_kobo, eth_wei, capacity)
select id, 'Regular', 2000000, '1000000000000000', 100 from event;
```

`npm run seed:catalog` creates the test events in the seven curated collections. `npm run sync:media` uploads the bundled artwork to Supabase Storage and moves legacy profile images into the private avatar bucket. Place public event covers in the `outsyd-media` bucket and use their public URLs in `events.image_url`.

## Outsyd Pro billing

| Plan | Monthly | Annual |
| --- | ---: | ---: |
| Basic | ₦5,000 | ₦60,000 |
| Premium | ₦10,000 | ₦120,000 |

1. Create the four recurring NGN plans in your Paystack business. Use the intervals `monthly` and `annually`. If you use the Plans API, enter the amounts in kobo. Leave the invoice limit open for automatic renewal. Add the matching `PLN_…` codes to the four `PAYSTACK_PRO_…` settings in [.env.example](.env.example). [Paystack Plans API](https://paystack.com/docs/api/plan/)
2. Add the merchant secret to the server environment as `PAYSTACK_SECRET_KEY`. Set `APP_URL` to your deployed HTTPS origin. Register `/api/paystack/webhook` for successful charges, subscription creation, cancellations and invoice updates. Test and live keys each require plans from the same Paystack mode. [Paystack webhooks](https://paystack.com/docs/payments/webhooks/) and [subscription notifications](https://paystack.com/docs/payments/subscriptions/)
3. In Outsyd, sign in and link a verified email in Profile if you signed in with a wallet. Open **Outsyd Pro** and choose a billing cycle and plan. Paystack hosts the card form. The app independently verifies the paid reference and amount, grants access through the paid period, and uses verified renewals to extend it. The **Manage subscription** button opens Paystack’s billing page. [Paystack subscription management](https://paystack.com/docs/api/subscription/)
4. Configure `TICKET_ENTRY_SECRET` with a random server-only value for signed ticket QR codes. Generate it with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Give each workspace its own entry secret and use a separate `CRON_SECRET`. Use Base Sepolia for promoted test events and Base Mainnet for live events. Existing Ethereum deployments can still use their configured Sepolia or mainnet issuer. Use `OUTSYD_SUPPORT_EMAIL` for the support inbox and route messages with the subject **Outsyd Pro Premium support** to your priority queue.

Basic includes up to five upcoming published events and one admission per buyer per event. Premium adds group purchase controls, featured eligibility, analytics, team check-in, discount codes, guest distributions and CSV export. Both paid plans receive an Early Access checkmark after payment. Each promoter manages their own events. Team members can check in attendees for events assigned to them.

The configured Paystack business receives both Pro subscriptions and NGN ticket revenue. Promoter ticket proceeds require a separate payout process. Refunded or disputed Pro subscriptions require an operator to review the paid-through date in Supabase and the renewal status in Paystack.

## Device notifications

1. Apply `20261215195336_web_push_delivery.sql` to the Supabase project used by the deployment. It stores browser subscriptions and records delivered notices per device. `20261215184153_workspace_maintenance.sql` is the separate migration for the admin maintenance switch.
2. Run `npx web-push generate-vapid-keys` once per deployment origin and put the key pair in `OUTSYD_WEB_PUSH_PUBLIC_KEY` and `OUTSYD_WEB_PUSH_PRIVATE_KEY`. Generate a separate random secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` for `OUTSYD_WEB_PUSH_CRON_SECRET`. Store the values in Netlify's server environment or an ignored `.env.local` for local testing. Keep the private key and scheduler secret out of Git. Reuse the key pair on redeployments so current device subscriptions continue to work. [Web Push key generation](https://github.com/web-push-libs/web-push#command-line)
3. Set `APP_URL` to the deployed HTTPS origin. After you publish on Netlify, `web-push-schedule` checks for new alerts every minute. For isolated local testing, call `POST /api/push/deliver` with `Authorization: Bearer <OUTSYD_WEB_PUSH_CRON_SECRET>` after enrolling a test device. Test and live deliveries follow the deployment's Paystack mode. [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)
4. Sign in and select **Allow notifications**, or open **Settings → Notifications → Notifications on this device**. Ticket updates and new event alerts default to on. Existing preferences carry over. Each device needs permission, and lock-screen visibility follows the operating system settings. On iPhone and iPad, open Outsyd from the Home Screen before allowing notifications. [Apple Web Push documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)

## Operations

- A reservation lasts up to 30 minutes. A payment received outside its reservation window, or verified after a seat is already taken, is recorded as `payment_review`. Review those rows against the provider and arrange refunds manually. Chargebacks and refunds also require operator follow-up. The app doesn't issue automatic refunds or cancel an existing NFT.
- Transfer Ticket accepts an Outsyd username or Ethereum wallet address. The worker verifies ownership, sends the transfer with the issuer, and updates My Ticket after confirmation. Direct ERC-721 transfers remain locked so the app and chain track the same owner. Deploy the updated contract and set `NFT_CONTRACT_ADDRESS` to enable transfers for newly issued tickets. Earlier contracts keep their original on-chain restrictions.
- Monitor unsuccessful worker calls, failed verification counts, and old unminted tickets. If a submitted mint is stuck, inspect its hash and the issuer wallet's nonce before replacing the transaction. A retry rebroadcasts the stored signed transaction.
- Outsyd uses one merchant and one chain per environment. The workspace handles event administration and venue check-in. Promoter settlements are handled separately.

## Design and sources

The app uses Outsyd's official combination mark, lime `#95FF00`, black, white, Clash Display, General Sans, and the sign-off “Go outside. Have fun.” See the [Outsyd Brand Guidelines](https://drive.google.com/file/d/1du5Sqq_PMGSvP4h66Y3lXuY67aJv1uMp/view?usp=drivesdk) and [Outsyd web artwork](https://drive.google.com/file/d/1cb3TRp2V2ySgld--2Klrmtmg1ft0BmIo/view?usp=drivesdk). The web layout uses Apple HIG patterns for clear primary actions, 44-pixel minimum action targets, keyboard-operable sheets, visible focus, text status feedback, and reduced-motion support. See [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility).

Preview imagery is illustrative. The main photo is by Yvette de Wit on Unsplash. The Tech Junkie and Workout collections use Pexels photos. [Main photo](https://unsplash.com/photos/group-of-people-attending-a-performance-8XLapfNMW04) · [Tech photo](https://www.pexels.com/photo/3183150/) · [Workout photo](https://www.pexels.com/photo/4498151/)

Automatic location uses a reduced copy of the [GeoNames cities15000 gazetteer](https://www.geonames.org/export/), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Outsyd rounds the city coordinates and uses them to find the nearest city in the browser. A manual city selection is saved on the device. **Settings → Notifications → Notification sounds** controls the account's chime for new in-app notifications. Browsers can require a tap or click before playing sound.

Outsyd uses Clash Display for headings and General Sans for body text and controls, following pages 24–25 of the brand guide. The app serves the original Fontshare variable webfonts. [Outsyd brand guide](https://drive.google.com/file/d/1du5Sqq_PMGSvP4h66Y3lXuY67aJv1uMp/view) · [Fontshare license](app/fonts/FFL.txt)

See [Database explained](docs/database.md) for the schema and its design decisions. Run `npm run typecheck`, `npm test`, and `npm run build` for local verification.
