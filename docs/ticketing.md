# Ticketing deployment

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
