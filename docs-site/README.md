# Outsyd Docs

This is the independently deployable documentation app. The bundled public guides live in `guides/`. They cover the supported attendee, promoter, check-in and public partner workflows. Example screens use fictional accounts and listings. A configured read-only Notion connection can take over publication.

## Run locally

Use Node.js 24. From `docs-site`, run `npm ci` and `npm run demo`. Open [localhost:3002](http://localhost:3002) to read the same bundled guides served by an unconfigured production build. FAQs in both local app workspaces open their answers here. Use `npm test` for publication and content tests and `npm run build` to verify production compilation.

## Import and edit the guides in Notion

1. Run `npm run export:notion` from `docs-site`. It creates one HTML file per public guide in `notion-import/`. Use Notion’s **Settings → Import → HTML** to select multiple files, or zip the folder and use the ZIP importer. Editable headings, paragraphs, lists and tables carry over. [Notion import instructions](https://www.notion.com/help/import-data-into-notion)
2. Import into a private editorial area. Give the pages clear titles and review any image links and cross-links after import. The export points to public Docs assets, which are reachable on the hosted Docs domain after deployment.
3. Connect the publication list using the steps below. Add one row per reviewed guide, using its filename without `.html` as the slug and the imported page’s ID. Approve the full set before switching the site to Notion so its navigation stays complete.

## Connect Notion

1. In [Notion integrations](https://www.notion.so/my-integrations), create an internal connection with **Read content** access. Keep its secret in `.env.local` inside `docs-site` or in the Docs hosting site's environment settings. [Create an internal connection](https://developers.notion.com/guides/get-started/create-a-notion-integration)
2. In your Notion workspace, create an internal table database named **Docs publication**. Add the properties below using their exact names and types. Set new entries to `Draft` by default. Use dedicated public-copy pages for this registry.
3. Connect the integration to the publication table from the table’s **Connections** menu. Grant it access to each public-copy page you intend to publish. Keep the pages private in Notion and grant the integration read access directly. [Notion connection capabilities](https://developers.notion.com/reference/capabilities)
4. Copy the table’s **data source ID** from the Notion data source settings. A database ID and a data source ID refer to different objects. Copy an article’s page ID from its page link and put it in the table’s `Page ID` column. IDs can include dashes. [Working with data sources](https://developers.notion.com/guides/data-apis/working-with-databases)

| Property | Notion type | Value |
| --- | --- | --- |
| Name | Title | Public article title |
| Status | Select | `Draft`, `Internal`, or `Approved` |
| Page ID | Text | ID of the existing Notion article |
| Slug | Text | Stable lowercase path, such as `getting-started` |
| Section | Select | `Getting Started`, `For Promoters`, `Ticketing`, `Developers`, or `Trust & Legal` |
| Order | Number | Lower numbers appear first in the section |
| Description | Text | Public article summary for the site and search engines |
| Policy reviewed | Checkbox | Additional approval for terms, privacy, security, fee, payout, and commission pages |
| Omit blocks | Text | Optional comma- or space-separated Notion block IDs to suppress |

| Environment variable | Purpose |
| --- | --- |
| `NOTION_DOCS_TOKEN` | Read-only internal connection secret, server-side |
| `NOTION_DOCS_DATA_SOURCE_ID` | The publication table’s data source ID |
| `OUTSYD_DOCS_URL` | Public canonical origin, eventually `https://docs.outsyd.fun` |
| `OUTSYD_APP_URL` | Destination for the **Open Outsyd** link |
| `OUTSYD_DOCS_MEDIA_HOSTS` | Optional exact public hosts for external article images and supported embeds |
| `OUTSYD_DOCS_LINK_HOSTS` | Optional exact public hosts for external article links |

## Approve and update articles

1. Review the actual article and registry description. Check that internal links and attachments are appropriate for the public site. Keep unreleased fee and payout rules, legal drafts, private files, and internal operational material in `Draft` or `Internal`.
2. Confirm that the article distinguishes provisional checkmarks from completed identity verification. Describe planned NIN and facial verification as planned until the service is available. Keep proposed fee terms labelled as proposed wherever editors approve discussion of them.
3. Choose a unique slug and set the registry row to `Approved`. For policy pages, use **Policy reviewed** only after the applicable editorial, legal or commercial review. Keep approved slugs and heading blocks stable.
4. Edit drafts away from the published copy. For substantial edits to an approved page, first change its row to `Draft`, allow the approval cache to refresh, finish your edit and review, then approve the new copy. Set the registry row to `Draft` or `Internal` to withdraw it. Previously downloaded or indexed copies are controlled by the reader or search provider.

With both Notion settings absent, the website serves its bundled guides. A configured connection uses the approved Notion catalog exclusively, including for search. Incorrect or incomplete connection settings fail closed. Keep the seven FAQ headings below on their existing slugs so that Notion imports preserve the app’s FAQ destinations.

| Slug | Keep these headings |
| --- | --- |
| `getting-started` | Find an event · Get started as a promoter |
| `payments-and-ticketing` | Payment and ticket status · Transfer a ticket |
| `event-entry` | Use your ticket at the door |
| `collectibles` | Claim a collectible |
| `account-settings` | Update your account |

The server checks the publication table every 30 seconds per warm server instance. It stops serving article content when that approval lookup is unavailable after the cache expires. Article blocks revalidate every five minutes. Search reads the approved catalog and article caches on demand, checks publication again before returning results, and sends responses with `no-store`. There are no public registry, credential, or raw Notion block endpoints.

The renderer handles headings, rich text, nested lists, tables, callouts, images, code, dividers, quotes, toggles, columns, approved nested pages and supported YouTube and Vimeo embeds. Use the bundled guide screenshots or deliberately public, unsigned images from an approved host. Uploaded Notion file URLs, signed asset URLs, internal routes, unapproved links and text with common credential patterns are suppressed. Human review remains necessary for confidential prose and screenshots. The website generates Previous and Next links from the approved group and article order. Use `Omit blocks` to suppress block IDs for legacy navigation or other editorial material.

Navigation is configured by section and order. Use each exported filename as the public slug. The bundled release leaves terms and fee or payout policies unpublished pending approval. The privacy and account controls guide describes product controls.

## Deploy on Netlify

For the Beta launch, publish the companion Docs project from the same GitHub revision first. Set its Open Outsyd link to the Beta site and use the published Docs URL as the app's Docs origin. The Beta build checks the home page, Getting Started guide, and return link. See the [Beta release setup](../docs/ticketing.md#publish-only-outsyd-beta-on-netlify).

1. Import the Git repository as a **new Netlify project** for Docs. In its build settings, use `docs-site` as the base directory and verify that Netlify finds `docs-site/netlify.toml`. The build command is `npm run build`, and the publish directory relative to the base is `.next`. Use the Next.js runtime to serve pages and search. [Netlify monorepos](https://docs.netlify.com/build/configure-builds/monorepos/) · [Next.js on Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)
2. Configure the public origins in the Docs project settings. Supply Notion settings only if you want the reviewed Notion catalog to take over. Give the Notion settings **Functions** scope and the intended deploy context. For an initial review, leave `OUTSYD_DOCS_URL` empty to keep the review host out of indexing. [Netlify environment variables](https://docs.netlify.com/build/environment-variables/overview/)
3. Deploy and test one approved direct article URL, an unapproved path, search, and the mobile menu on the assigned `netlify.app` URL.
4. Open **Domain management → Add a domain** and add `docs.outsyd.fun` to the Docs project. If DNS is managed elsewhere, add a `docs` CNAME pointing to the exact Netlify hostname shown in its domain setup. Keep the existing root and `www` records for the app. Wait for Netlify to confirm DNS and provision HTTPS. [Set up a custom domain](https://docs.netlify.com/manage/domains/set-up-a-custom-domain/)
5. Set `OUTSYD_DOCS_URL=https://docs.outsyd.fun` in production and redeploy. Review `/robots.txt` and `/sitemap.xml`. Approve the FAQ source pages using the slugs `getting-started`, `payments-and-ticketing`, `event-entry`, `collectibles`, and `account-settings`. Keep the linked Notion section blocks when editing those pages so deep links still resolve. Hosted Docs and FAQ links use `https://docs.outsyd.fun` by default. Set `NEXT_PUBLIC_OUTSYD_DOCS_URL` in the main app build if you use a different public Docs origin, such as its Netlify URL.

## Review checks

The automated suite tests approval gates, withdrawal, heading anchors, restricted links and media, search exclusions, Notion pagination, upstream failure and the bundled guides. Test desktop, tablet and phone layouts, then check those same paths against the reviewed Notion catalog before switching the public site.
