# How the Outsyd database works

The app uses managed PostgreSQL in the [Outsyd Supabase project](https://supabase.com/dashboard/project/hwlvrrrfhoylmpsxbwtl). Open [Table Editor](https://supabase.com/dashboard/project/hwlvrrrfhoylmpsxbwtl/editor) to browse its application tables. Anvil test records and the original local profiles are retained in `.outsyd-local/outsyd.sqlite`. The app joins Supabase, Privy, Paystack and Ethereum using order IDs, Privy user IDs, provider references, and token IDs.

## Earlier draft

The original five tables live in the private `outsyd_draft` schema, including their original IDs, prices, user records and relationships. In Table Editor, choose that schema to view the originals. The nine event copies are published in `public.events` as test listings with new dates in West Africa Time and a test venue. Their Regular ticket prices convert the original NGN amounts to kobo. The original values remain in `outsyd_draft.events`.

## Read the tables in the order a customer uses them

| Table | What one row represents | Why it exists |
| --- | --- | --- |
| `events` | One event, with a title, public URL slug, description, date, venue, city, category, and image | Discovery uses one row for event details. `published` lets a draft stay hidden, `published_at` dates its notification, `ends_at` marks when the event finishes, and `featured` controls the hero. The app displays timestamps in West Africa Time. |
| `ticket_types` | One admission option for an event | Regular, VIP, VVIP and optional Table bookings can have separate prices and capacities while sharing the event’s venue and date. `active` closes sales for that tier. |
| `orders` | One checkout attempt with a quantity, total, payment method, buyer, and selected wallet | The order records the final price agreed at checkout. An inventory reservation counts every admission in the order. |
| `tickets` | One NFT issuance job per admission | Each ticket has its own ID and token even in a group checkout. The table tracks the mint transaction and records the current owner after confirmation. |
| `ticket_transfers` | One request to move an issued ticket | The worker records the signed transaction before broadcasting so retries use the same transaction. It updates ticket ownership after on-chain confirmation. A transfer keeps the original payment attached to the buyer. |
| `profiles` | One private attendee profile keyed by its Privy user ID | Name, unique username, phone, address, city, date of birth and gender are required. Event interests are optional. Login email and linked wallets stay in Privy. |
| `member_settings` | One set of account preferences and lifecycle timestamps | `preferences` controls which in-app notices to show. Preference updates merge only the changed settings in one database statement. `read_through` tracks when the buyer last cleared unread notices. `deactivated_at` pauses access until the user reactivates. Theme is a device preference saved by the browser. |
| `collectible_campaigns` | One giveaway item for one event | `quantity` sets how many distinct verified buyers can receive the offer. `promoter_did` controls who can view its delivery details. `active` pauses new offers. |
| `collectible_offers` | One buyer’s offer for one campaign | `order_id` proves a ticket purchase qualified. The response and timestamps keep pending, approved and rejected offers visible. Shipping fields hold the details the buyer agreed to share. |

The profile's `avatar` references a private WebP in the `outsyd-avatars` Storage bucket. The API re-encodes uploads to remove metadata and returns a temporary signed URL to the authenticated owner. Public artwork, brand images and the default avatars live in `outsyd-media`. During the local test, profile and ticket records stay in SQLite and the NFT is recorded on Anvil.

`events.collections` saves the curated sections a listing appears in. An event can belong to more than one section while retaining its category and city for Discover filters. `events.is_test` marks a listing for checkout testing. Home features up to three events in the selected city and uses the same city for Events for you.

`collectible_campaigns.image_url` points to the product photo for an offer. Buyers see that photo before choosing a response, and the photo stays visible on approved and rejected offers. Outsyd’s tee and cap artwork is served from the public media bucket.

The cap photo comes from the [Outsyd brand guidelines](https://drive.google.com/file/d/1du5Sqq_PMGSvP4h66Y3lXuY67aJv1uMp/view). The standalone tee mockup was made with the built-in image generation tool using the brand guide photos as references and this prompt.

> Create a standalone front-facing product mockup of the lime Outsyd tee in the first reference, retaining its exact black Outsyd wordmark over the yellow dot pattern. Match the cap reference’s green studio gradient, product lighting, and centered composition. Show the whole cotton shirt in landscape 4:3, with no person, mannequin, hanger, or extra text.

### Every checkout and issuance field

- **Identity and links.** UUIDs are unique record IDs. `ticket_type_id` links an order to its tier. `event_id` links the tier to its event. `tickets.id` identifies one admission, and `tickets.order_id` links every admission in a group purchase to its shared payment. `orders.privy_did` records the buyer. `tickets.owner_did` and `owner_wallet` track the current holder.
- **Price and destination.** `price_kobo` and `eth_wei` on an order are the unit price multiplied by `quantity`. `eth_wei` is a validated decimal string so the JavaScript and database boundary preserves the exact integer. The checkout records the destination, wallet and chain at purchase time.
- **Reservation.** `created_at` starts the order and `expires_at` ends its hold. Expired pending orders release inventory automatically when counted. They remain available for reconciliation.
- **Payment evidence.** `checkout_url` resumes a Paystack checkout. `submitted_hash` is a candidate ETH transaction supplied by the buyer. `payment_ref` is a unique verified reference, and `paid_at` is the time reported by the provider or the Ethereum block. The order progresses from `pending` to `paid` or `payment_review`. The worker rotates through pending orders using `last_checked_at`.
- **Token identity.** `chain_id`, `contract_address`, and `token_id` identify the NFT. The token ID derives from the order UUID, so every retry targets the same token.
- **Mint retries.** `mint_raw` holds the signed transaction until the worker confirms it. Persisting the signed bytes before broadcast means a networking failure can be retried with the same transaction hash. `mint_hash` is the Etherscan reference. `lease_token` and `lease_until` temporarily assign work to one scheduler call. `attempts` and `retry_after` control rechecks. `minted_at` records the time the worker confirmed the transaction and verified ownership.

## What happens when someone buys a ticket

1. Privy verifies a wallet signature or an emailed code. The server verifies the issued access token and checks the selected wallet against the user's linked Ethereum wallets. Supabase stores the buyer's Privy ID and wallet address. Paystack gets the submitted receipt email when needed.
2. `reserve_outsyd_order` locks the event and ticket type while it counts paid admissions and active holds. The event lock prevents simultaneous checkouts across different tiers from bypassing the per-account limit. Retrying the same checkout reuses the order ID.
3. Paystack's webhook is authenticated and the server queries the Paystack API for the exact reference, amount, currency and channel. For ETH, the server validates the chain, successful receipt, confirmations, sender, recipient, amount and an order ID encoded in the transaction data. Browser callbacks and submitted hashes start verification.
4. `settle_outsyd_order` locks the same inventory row, saves the verified payment and creates the ticket row as one transaction. Late or oversubscribed payments enter `payment_review` for an operator. A repeated notification returns the saved state.
5. `claim_outsyd_ticket` grants a short database lease to a worker. The worker signs and saves the transaction, broadcasts it, checks Ethereum confirmations and verifies the wallet's ownership. The ERC-721 contract also disallows minting the same token ID twice. The buyer can follow the finalized ticket to Etherscan from My tickets.

## How collectible eligibility and notifications work

When the database creates a ticket row after a verified payment, it locks the event’s active campaigns while allocating offers. The first eligible buyers in verified settlement order get one offer per item while stock lasts. A repeated verification or another order from the same buyer cannot claim a second offer from that campaign. A rejection uses the original offer and leaves it in the buyer’s history.

An acceptance saves the buyer’s name and delivery address from the profile at the moment they accept. The assigned promoter sees those fields in **Collectible fulfillment**. The buyer’s phone, email, birth date, gender and interests are kept outside the delivery record. The shipping snapshot preserves the address that the buyer provided for this specific offer if their profile changes later.

The app builds the notification feed from publication dates, event end times, paid orders, NFT issuance and collectible offers. It compares their timestamps with `read_through` for the unread indicator. The Tickets dot comes from the count of pending offers, so it remains visible even if collectible notifications are turned off.

## Access, constraints and indexes

Application tables have Row Level Security enabled. Browser roles have no table or function grants. The Next.js server fetches public event fields for the storefront and scopes private queries to the verified Privy user ID. Server-only Supabase credentials let the backend carry out inventory and payment operations. Database functions run as the caller and explicitly grant execution only to `service_role`.

Foreign keys prevent orders referring to missing tiers or tickets referring to missing orders. Positive capacity and prices, payment-state checks, and wallet formats are validated in the database. A unique verified payment reference avoids applying a payment twice. A unique NFT identity avoids two database tickets claiming the same NFT. Indexes support upcoming events, inventory counts, the buyer's order history, the reconciliation queue and mint worker.

Ethereum publicly exposes wallet addresses, token IDs and NFT metadata. An ETH payment also puts the order UUID into its transaction data, and the minted token ID is derived from that UUID. The UUID is a lookup key rather than a credential. Email addresses, Paystack references and the complete buyer history are kept off-chain. The NFT records the event details at mint time, so later database edits affect the storefront and order views while the original token metadata stays on-chain.

## Outsyd Pro and promoter access

| Table | Why it exists |
| --- | --- |
| `pro_checkouts` | Records the chosen plan, billing cycle, price, and merchant environment before the server sends the user to Paystack. A unique open checkout lets that user resume the same payment. |
| `pro_payments` | Records each verified payment reference and the billing period it bought. A unique reference prevents duplicate webhook deliveries from extending access twice. |
| `pro_memberships` | Holds the current paid plan and expiration for each account and payment environment. Every protected promoter action checks that row. The test environment has separate entitlements. |
| `promoter_profiles` | Stores the promoter’s public name, city, handle, bio and verification status. Attendee details stay in `profiles`. |
| `promoter_discounts` | Sets a campaign’s percentage, use limit and expiration. The database applies the discount while locking the event and reserving inventory. |
| `promoter_team` | Grants one user check-in access to one event while the event owner has Premium. |
| `promoter_checkins` | Records the check-in time and staff account. One row per NFT ticket prevents a repeat scan from admitting another guest. |
| `promoter_grants` | Records a guest ticket distribution so a retry reuses the batch. Its tickets share the normal issuance queue and capacity limits. |

`events.promoter_did` ties a listing to its owner. Premium badges and featured eligibility depend on an active entitlement. Each signed entry code is valid for two minutes and is tied to the ticket’s current owner and latest confirmed transfer. The check-in function validates that state before admitting the guest.

Promoters complete registration before activating Free, starting a paid checkout or using their workspace. Existing paid members keep their billing status and complete registration to open the workspace. Registration is scoped to the test or live environment. Free has no billing cycle and supports saving and editing event drafts. Basic and Premium unlock publishing and ticketing. Existing listings keep their paid ticket entitlements during promoter registration.

`promoter_registrations` stores one attempt per account and environment, with an opaque Smile ID reference, status timestamps and the Free activation date. Promoters submit their NIN and live selfie on a single-use Smile ID link. The callback confirms the signed request and checks the matching job directly with Smile ID. Outsyd discards the link at completion and stores the result without collecting the ID number, selfie or biometric response.

Before enabling registration, apply the migration and configure Smile ID Biometric KYC for Nigeria with the `NIN_V2` ID type and Smile Links. Set `SMILE_ID_PARTNER_TEST` and `SMILE_ID_KEY_TEST` for sandbox and the corresponding `_LIVE` settings for production. Use a public HTTPS `APP_URL` and a public HTTPS `PROMOTER_PRIVACY_URL` that covers this verification. Allow the app domain for callbacks in Smile ID. The callback paths are `/api/promoter-verification/test` and `/api/promoter-verification/live`. Complete the Smile ID sandbox flow before enabling production.
