# Ticketing deployment

## Publish only Outsyd Beta on Netlify

Create the app and Docs projects from the same reviewed GitHub revision. Use the repository root, `npm run build:beta`, `.next`, and Node.js 24 for the app. Keep the app unpublished until the companion Docs project has passed its checks. The app's `netlify.app` address serves the Beta landing page at `/` and the app at `/app`.

Set `OUTSYD_BETA_ONLY=1`, `NEXT_PUBLIC_CHAIN_ID=84532`, and the Paystack Test secret key in the app project's environment. Set `APP_URL` to its HTTPS origin and configure the Test database, Privy app, existing Base Sepolia ticket contract, funded Sepolia minter, RPC settings, and worker secret. The existing Sepolia tickets keep their current contract. Plan a separate Base Mainnet issuer for the eventual Live launch. Give the build and functions their required settings and keep secrets server-side. Keep Live Paystack settings out of the Beta project. Add the Beta origin to the Privy app's allowed origins.

In Paystack Test mode, register `/api/paystack/webhook` on the published site and verify a sandbox purchase. The published Beta project runs the ticket worker against Base Sepolia and Paystack Test. Check that the ticket appears in My tickets after the payment, then confirm the Netlify worker logs. Configure the Web Push settings for Beta and verify delivery on supported devices.

Publish [Outsyd Docs](../docs-site/README.md) from `docs-site` first. Set `OUTSYD_DOCS_URL` to its own HTTPS address and `OUTSYD_APP_URL` to the Beta HTTPS address. Set `NEXT_PUBLIC_OUTSYD_DOCS_URL` on Beta to the published Docs origin. The Beta build checks the Docs home, Getting Started guide, and Open Outsyd link before it builds. Confirm that the deployment uses the current Netlify Next.js adapter, at least `5.16.12` for the December 2026 security fixes.

For real payments later, create a separate Live project with its own environment and payment callback. If the same Privy app is used, existing accounts can sign in. Test tickets and Live tickets are scoped to their own workspaces.

## Temporary live Paystack checkout on Base Sepolia

Paystack processes real NGN payments for published live events. Outsyd issues their NFTs on Base Sepolia. These tickets remain on Base Sepolia after the Mainnet cutover. Direct ETH checkout is disabled during the temporary pairing.

Use `NEXT_PUBLIC_CHAIN_ID=84532`, `OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA=1`, the live Paystack key, and the Base Sepolia ticket contract and funded minter. The published Netlify worker uses chain `84532` in this mode. The Paystack test environment has its own events and ticket queue.

For local development, keep the Paystack test preview on port `3000`. Use `.env.sepolia-live.local` to override the Paystack key, `APP_URL`, worker secret, and temporary checkout flag on port `3001`.

```sh
node --env-file=.env.local --env-file=.env.sepolia-live.local node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3001
node --env-file=.env.local --env-file=.env.sepolia-live.local scripts/run-local-ticket-worker.mjs --live-sepolia
```

## Base Mainnet cutover

1. Deploy the [production ticket contract](../README.md#launch-ticket-sales-on-base) and fund its minter with Base Mainnet ETH.
2. Finish pending Sepolia payments and mints before changing the live issuer. Keep the old issuer available while it still handles transfers for Sepolia tickets.
3. Set `NEXT_PUBLIC_CHAIN_ID=8453` for Netlify Builds and Functions, replace `NFT_CONTRACT_ADDRESS` and `NFT_MINTER_PRIVATE_KEY` with the Mainnet settings, and remove `OUTSYD_LIVE_PAYSTACK_BASE_SEPOLIA`.
4. Publish the new build and check the Netlify worker logs. Update the README and this page to reflect the Mainnet cutover.
