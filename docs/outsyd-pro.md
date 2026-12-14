# Outsyd Pro soft launch

## What the build supports

An existing Privy member registers as a promoter from Outsyd Pro on desktop. The form uses the member’s existing profile and collects the promoter name, type and description, plus optional promoter email, website, social profile and evidence links. Registration goes straight to plan selection. Individuals can use their personal name.

An authorized administrator can restrict or restore promoter access. Account moderation records the administrator, previous status, outcome and note. Active restrictions block workspace actions, public promoter pages, affected listings and new ticket reservations. Existing orders remain recorded.

Registered promoters choose Free, Basic or Premium. The Free tier lets them create, edit and publish events with prices up to ₦2,000 per ticket. Free listings have no rating or checkmark. Basic and Premium retain their published benefits and existing Paystack prices and billing intervals. Desktop Profile shows Pick a plan or Active as appropriate. On mobile, Profile directs promoters to the desktop app.

## Payments and checkmarks

- The checkout requires acknowledgement of the Early Access disclosure. The server stores its version and acceptance date against the checkout.
- Paystack links, independent payment verification, webhook authentication, renewals, retries and the billing-management link are reused. Paid access is time-bounded. A subscriber can cancel auto-renewal in Paystack and choose another tier when the paid period ends. There is no mid-cycle proration flow.
- Subscription history and downloadable receipts use verified payment records. Full processed refunds and resolved disputes with a confirmed reversed transaction reconcile paid access. Partial adjustments need the billing team’s review. Ticket proceeds and subscription payment records use separate tables.
- The server derives the public checkmark from membership, registration, rollout state and identity evidence. Basic uses brand green **#95FF00** and Premium uses yellow **#FFF200**. Early Access badges are outlined and have an explicit identity-status label. Official badges are filled only after accepted live Prembly results. The card omits the badge in the compact Home shelf where the full label would crowd the event.
- Catalog data can be cached. Badge eligibility, featured eligibility and promoter restrictions are checked against current data when the app serves the event.

## Verification and review

The default mode is **disabled**. Promoter onboarding and Paystack work in this mode without collecting a NIN, selfie or biometric data.

The synthetic provider runs only outside a production build and only in the Paystack test domain when `VERIFICATION_MODE=simulation`. A registered paid test promoter can call `POST /api/promoter-identity` with a synthetic scenario. Use the returned reference to deliver a follow-up result to a pending case or replay a result. The simulation stores separate check outcomes and exercises success, invalid NIN, profile mismatch, face mismatch, liveness failure, pending, outages, timeout, insufficient balance, rate limiting, duplicate or delayed callbacks, technical errors and manual review. The technical scenarios return synthetic outcomes without external requests. A simulation case cannot grant an official checkmark.

The rollout records its phase independently of provider mode. Once a live adapter is ready, the rollout action creates deadlines for eligible live Early Access members. Reminders come from the existing in-app feed. Pausing freezes badge deadlines, and resuming shifts eligible deadlines forward by the pause duration. Reviewers can extend individual deadlines with a reason. An expired provisional badge does not expire the membership. A valid new live verification can restore the correct badge. Identity revocation remains separate from promoter registration.

Open `/admin/promoters` as an allowlisted Privy account to moderate accounts, search by promoter and member information, filter by plan and status, see summary counts, and configure grace, reminders and attempt limits. Rollout controls require server-confirmed live readiness to launch or resume. Live readiness is currently disabled. The audit log is server-only.

## Implementation map

| Area | Files |
| --- | --- |
| Promoter and subscription endpoints | `app/api/pro-billing/route.ts`, `lib/server/promoter-registration.ts`, `lib/server/pro-billing.ts` |
| Promoter screens and public badges | `app/promoters`, `app/pro-badge.tsx`, `app/event-card.tsx`, `app/events/[slug]/event-detail.tsx`, `app/p/[slug]/page.tsx` |
| Admin and verification boundary | `app/admin/promoters`, `app/api/promoter-admin/route.ts`, `app/api/promoter-identity/route.ts`, `lib/server/promoter-identity.ts` |
| Notifications and catalog | `lib/server/member-activity.ts`, `lib/server/db.ts`, `lib/server/storefront-catalog.ts` |
| Schema and regressions | `supabase/migrations/20261214105511_promoter_soft_launch.sql`, `supabase/migrations/20261214115914_promoter_self_service_plans.sql`, `supabase/migrations/20261214120202_keep_promoter_plan_selection.sql`, `scripts/ticketing.test.mjs` |

The migration extends the existing registration and subscription tables and adds promoter account history, identity cases, rollout settings and per-promoter deadlines. All new tables enable RLS. Application roles have no direct access. Server-only RPCs run as the caller and restrict execution to the service role. Privy token validation and explicit reviewer permissions protect the API. The promoter form accepts evidence links. It has no upload or field for NIN, selfies or biometric data.

## Deployment checklist

1. Review the migration and rehearse applying it in staging. Configure `OUTSYD_PROMOTER_ADMINS` as a comma-separated list of authorized Privy DIDs. Apply the reviewed migration before rolling out the app.
2. Set `VERIFICATION_MODE=disabled`. Confirm that promoter moderation is staffed and promoter terms and privacy copy have been approved for launch.
3. Configure the existing Paystack plan IDs, secret, webhook and HTTPS app URL. Test checkout, renewal, cancellation and full reversal in Paystack test mode. Confirm settlement and refund handling with the billing team before switching to live credentials.
4. Once the business is approved by Prembly, confirm the available NIN, registry-photo matching, profile consistency and liveness products in the official documentation. Prefer provider-hosted capture where available, and review consent, privacy and retention before capture begins.
5. Implement the documented sandbox and live adapters at the provider boundary. Add validated callback correlation, server-side confirmation, account and environment binding, and operational rate limits. Exercise pending cases, duplicate delivery and outages with the provider before enabling live readiness.
6. Confirm the live service operationally before opening the rollout. Configure grace and reminder settings, then verify notification, deadline, pause, resume and badge behavior in staging. Keep billing operational during verification outages.

## Verification limits

Prembly sandbox and live API calls require provider onboarding, credentials and a validated integration. No provider calls or real financial transactions are part of the automated suite. The SQL suite exercises promoter registration, simulation isolation, deadline changes, suspension, checkout idempotency and full reversal reconciliation with fixtures. Hosted staging access and live account checks remain deployment gates.

Sources [Prembly API reference](https://docs.prembly.com/api-reference) and [Paystack webhooks](https://paystack.com/docs/payments/webhooks/).

## Complimentary Basic and Premium access

In the Supabase Table Editor, open `public.pro_premium_access_grants`. Add the exact Privy DID of a registered promoter, set `domain` to `live` or `test`, set `expires_at` to a future timestamp, and enter a `reason`. Set `plan` to `basic` or `premium`. Set `skip_identity_verification` to `true` for a waiver or `false` to keep the regular verification rules. Existing Premium grants default to a waiver. Leave `revoked_at` empty. The grant lasts until it expires or you set `revoked_at`. To grant access again, update the existing row and clear `revoked_at`.

The grant gives the user the selected plan in that environment. The subscription history records actual Paystack payments, and existing renewals keep their billing schedule. The account and promoter registration must be in good standing. A waiver is labelled as such and does not record an identity match. Accounts that have completed verification keep their verified badge.

Basic and Premium promoters can edit registration details and upload a separate public photo under **Promoter profile**. Public profiles show the promoter’s name, type, city, bio, website, social link and published events. Registration email and authorization evidence stay private. Event pages link to the promoter’s profile from the name and photo.

## Home discovery and featured events

Home ranks upcoming events with available tickets in the selected city using the member’s profile interests and categories matched by recent searches. Only the category and its latest search timestamp are stored for the account. Search interest fades over 30 days. The feed limits repeats in its first recommendations when more categories are available.

Open **Promoter management → Manage Featured Events** from an account in `OUTSYD_PROMOTER_ADMINS`. Select a city to preview its three slots and use **Feature event** to mark an eligible listing as an Outsyd pick. Premium promoters can submit their own listings with **Include in featured discovery**. The carousel gives Outsyd picks priority, then uses eligible Premium submissions. Within each group, community ratings affect rank and carry more weight as the vote count rises. Unrated events start at a neutral score, and the sooner event wins when scores tie. Slots can remain empty.

A candidate must be published and upcoming in the selected city, with a title, category, venue, a description of at least 20 characters, a cover, and an active ticket tier with available capacity. Sold tickets and active reservations count toward capacity. The live carousel excludes test listings and requires artwork beyond the default cover. Restricted promoters are removed from the public catalogue.

Basic and Premium promoters can add an optional promoter rating in the event editor. The event page labels it separately from the community average. Signed-in members can leave or update one vote per eligible published event. A promoter’s own rating stays separate from the votes used for Featured Events. Free-plan events have no rating controls or public ratings.



