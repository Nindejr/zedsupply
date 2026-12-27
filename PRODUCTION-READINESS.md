# Production readiness

**Status, 7 November 2026.** The website orders through WhatsApp; connected mode is built but
off (`settings.api.enabled: false`). The hosted Supabase project has migrations 001–044 applied
(accounts, server quotes and checkout, stock, payment attempts and refunds, shipments and
handover codes, priced delivery, receipts, seller teams and applications, rider applications)
and the server functions deployed. Every push runs the unit, database (all migrations and SQL
suites on PostgreSQL) and browser tests in GitHub Actions.

Migration 031 (staff-role concurrency protection) 032 (vouchers staff can manage, with limits, and the sales report) and 033 (opt-in cart reminders) are applied, with `daily-jobs` and `send-notifications` redeployed.

Before going further:
1. **Staging rehearsal**: the checklist in [integration readiness](INTEGRATION-READINESS.md#staging-rehearsal).
2. **Business facts**: `npm run check:launch` lists them (legal name, street address, support
   hours, delivery and returns approval, verified VAT position, PACRA and TPIN in the footer,
   delivery estimates, `allowDemo: false`). The code won't invent them.
3. **Releases**: `npm run release` moves every page and the service worker to the next version
   and rebuilds the shop pages; `tests/release.test.cjs` fails if any page is out of step or an
   inline script's CSP hash is missing or stale.

The sections below are the review of 29 October 2026, kept for its history: some of the "needs a
server" items have since been built (see integration readiness). It leaves out the business and
legal steps and lists only the technical work.

## Where things stand

Zed Supply works in production today as a **WhatsApp-ordered storefront**. Zed Supply edits the catalogue in `js/catalogue.js`. Buyers browse, search, filter, set their location, see delivery estimates and send itemised orders on WhatsApp. Zed Supply staff then confirm the price, delivery and payment.

The marketplace features are **prototypes that live only in each visitor's browser**:

- sellers listing and editing their own products
- buyer accounts
- order tracking
- reviews
- complaints
- saved addresses
- seller promotions, deals and store locations

They can't work for real until a server stores them. The database for that server is designed and tested (migrations 001–010 pass on PostgreSQL 18, including concurrency and row-level security tests), but nothing connects the website to it yet.

So there are two possible launches:

1. **Stage 1, WhatsApp marketplace (close to ready).** Zed Supply manages the catalogue and every order. This needs only the "Before launch" list below.
2. **Stage 2, self-service marketplace.** Sellers manage their own stores and buyers have real accounts. This also needs the backend work further down.

## Independent local QA follow-up (27 December 2026)

**Connected launch remains blocked.** The local launch check reports disabled API access, missing business details, outstanding policy and VAT decisions, payment sandbox acceptance and demo settings. Keep real payment prompts disabled until reconciliation is verified.

The follow-up reviewed commit `b70c83e`. All 119 automated checks and 210 Chrome browser tests passed. Eight desktop pages at 1440 by 900 also passed automated accessibility and horizontal overflow checks. CSP hashes matched. These checks do not establish full accessibility or cross-browser compatibility.

A disposable PostgreSQL 18 instance applied 48 migrations and passed 28 SQL suites, concurrency checks, local function and notification tests, and two seed runs. The test setup now starts with the same broad API grants as hosted Supabase, so a missing revoke in a migration fails the tests. The new `db/tests/hosted_grants.sql` checks the five column-level write limits across four tables (including separate insert and update limits on product questions), checks that visitors have none of them, and checks that a new table, sequence or function gives the API roles no access.

Migration 048 is applied to staging and production (both list `20261227000048` as applied, 27 December 2026). This follow-up covered defensive checks only; live payment and messaging providers and an independent penetration test remain unverified.

## Security review and penetration test (27 December 2026)

Tested: every page, the admin, all 72 tables, the public and staff database functions, the server functions, storage and sign-in, using unit, browser and database tests, a browser run where every text value from the database carried HTML, addresses with HTML in them, anonymous read-only probes of the staging API, and buyer, store and staff attack attempts on a local database built with Supabase's own default permissions.

**Held:** no secrets in the repository or its history; `npm audit` clean; no private file is served; anonymous visitors read only the catalogue and can't list storage; every privileged function checks its caller; staff functions and staff-wide reads need the authenticator code (aal2), enforced in the database; buyers can't make themselves staff, join or verify a store, turn on VAT, change an order's total, payment or status, record payments or post reviews without a delivered purchase; tracking links are unguessable (122-bit) and show no personal details; webhooks need a constant-time HMAC signature and scheduled jobs a 32+ character secret; request bodies are capped.

**Fixed:**
- Three notices put server text on the page as HTML (the cancel confirmation, a store's price-schedule error and a demo deal link). They now escape it; the page's script rules would already have stopped a script running.
- Migration 048: hosted Supabase grants anon and signed-in users every privilege on new tables and functions by default. Row-level security and the function checks refused that access, except that **five column-level write restrictions did not hold across four tables**: a buyer could post a question with a ready-made "seller" answer, and a store could un-hide a question staff had hidden and rewrite the buyer's words. The migration removes the default access, so the hosted projects hold exactly the permissions the tests check, and future tables start with none.

**Open, before orders go through the database on the live site:**
- **Guest-order abuse.** Guest orders are limited to 10 per phone number a day, but rotating numbers gets past that. Each order takes stock and queues a WhatsApp message to the number given, and unpaid orders (other than lay-bys) are never cancelled automatically. Add a bot check on guest checkout (for example Cloudflare Turnstile, which is free), cancel unpaid guest orders after a set time so their stock returns, and limit orders per network address in the place-order function.
- **Frame protection on GitHub Pages.** A `<meta>` tag can't stop another site framing the shop; the admin refuses to run framed, and staging sends `X-Frame-Options: DENY`. Serve the live site from a host that sends headers (as staging does) before buyers sign in there.
- **Email sender.** Supabase's built-in sender only reaches the project's team, a few emails an hour, and its templates can't be changed. Buyers and sellers need a code in the email, so connect an SMTP service (for example Brevo) and add `{{ .Token }}` to the Magic Link template before opening sign-in to them.

## Data protection review (11 December 2026)

Checked against Zambia's Data Protection Act No. 3 of 2021, every table, function, storage bucket, server function and page.

**Already in place:** row-level security on every table; every privileged function sets its search path and checks who is calling; staff need an authenticator app code (aal2) and every staff change is logged; sign-in is by email code, and the session is kept only for the open tab (sessionStorage); uploads have size and type limits, and support files and delivery photos are in private buckets with per-person folders; photos added in the browser are re-drawn on a canvas, which drops location (EXIF) data; analytics and advertising load only after Accept; no secrets in the repository or its published history; `npm audit` finds no vulnerable packages; user text is escaped before it is shown.

**Fixed (migration 038, the account page, admin and daily-jobs):** who wrote a review or question is no longer visible through the public API; shop settings (including staff security switches and AI cost limits) are owner-only; staff read only their own staff log entries; staff can no longer edit listings directly without a log; buyers can download their data and delete their account themselves; guest orders are limited per phone number, however the number is written (migration 039); old message logs, AI records and quotes are removed on a schedule; the admin panel refuses to run inside another site's frame; delivery photos are re-drawn before upload so they no longer carry where they were taken (the buyer's home), and a photo that can't be re-drawn is refused rather than sent as it was; the local auth settings use 10-minute sign-in codes and a 60-second resend gap.

**For the owner to do (not code):**
- Apply the same auth settings to the hosted project in the Supabase dashboard (Authentication): email code expiry 600 seconds, 60 seconds between emails, secure password change on, and leaked-password protection on if passwords are ever enabled. `config.toml` only configures local development.
- Fill in the privacy policy placeholders (retention period for enquiries, Data Protection Commissioner registration, street address) and have a Zambian legal adviser review it and the terms.
- Register with the Data Protection Commissioner if the Act requires it for Zed Supply, and keep a short written breach plan: who decides, how buyers are told, and how the Commissioner is notified within the time the Act sets.
- Turn on daily backups (Point-in-Time Recovery needs a paid Supabase plan) and keep the database password and service key only in the password manager.
- Check the `account_deletions` list in Supabase occasionally: any row with `sign_in_removed = false` needs the sign-in removed under Authentication, Users.

**Yango review (11 December 2026, migration 040):** sellers no longer read whole order rows; they see the buyer's name, phone and address only from confirmation until 3 days after delivery, and each look is recorded. Buyers see whether cancelling is instant, needs approval or is too late, and can share a tracking link that shows progress only.

**Tax and registrations (11 December 2026, migration 043 applied):** checked against ZRA's *VAT Guide 2023*, the Parliamentary Budget Office's *Brief on the Money Bills Supporting the Implementation of the 2026 Budget* (November 2025) and the Data Protection Commission's *Guide to Registration of Data Controllers and Processors*. Figures from the 2026 Money Bills were proposals in that brief; confirm the enacted Acts with ZRA or a tax adviser before relying on them.

| Obligation | Rule (source) | Status in the shop |
|---|---|---|
| Company and TPIN | Register with PACRA, then ZRA for a TPIN | PACRA number and TPIN are placeholders in every footer |
| Turnover tax or income tax | Turnover tax for turnover up to K5 million a year; 2026 Bill: first K30,000 a year exempt, late payment penalty cut from 5% to 0.5% a month (PBO brief) | Owner's choice with an accountant; the Seller School lesson explains it to sellers |
| VAT | Must register when taxable turnover exceeds or is likely to exceed K800,000 in 12 months; voluntary above K400,000; standard rate 16%; returns by the 18th of the next month; records kept 6 years (VAT Guide). Threshold unchanged for 2026 | VAT stays off (`vat.registered: false`) until registration is confirmed |
| Marketplace as agent | Each seller accounts for VAT on its own sales; the agent charges VAT on its commission and invoices the seller for it; an agent may invoice in its own name only if both it and the seller are VAT-registered (VAT Guide part 9) | 043: a store charges VAT only with a checked TPIN; commission invoices to sellers aren't built yet |
| Tax invoices | VAT-registered suppliers issue tax invoices through ZRA Smart Invoice (Electronic Invoicing System), with fiscal code and serial numbers (VAT Guide 6.3) | Receipts always say they aren't tax invoices; Smart Invoice isn't connected. Needed before Zed Supply charges VAT itself |
| Electronic payment at point of sale | VAT-registered suppliers must offer an electronic payment machine, unless they take payment only electronically (VAT Guide 8.7) | Check before VAT registration if cash on delivery is kept |
| Employer | PAYE with ZRA, NAPSA and NHIMA once staff are employed | Not applicable until staff are hired |
| Mobile money | The 2026 Mobile Money Transaction Levy Bill raises the levy on person-to-person transfers | Affects payout costs; no change in the shop |
| Packaging | The 2026 Customs and Excise Bill raises excise duty on single-use plastics from 30% to 100% | Consider paper or reusable packaging |
| Data protection | Every data controller and processor must register with the Data Protection Commission, renewed every 12 months, and display the certificate; fees depend on size (micro K66.80 application plus K666.80 certificate); appoint a Data Protection Officer (s.48); storing personal data outside Zambia needs separate authorisation (s.70) | Registration number and authorisation reference are placeholders on the privacy page; Supabase, Google and Microsoft Clarity store data outside Zambia |

**Price rules (11 December 2026, migration 042 applied):** connected sellers get `#/pricing` with price limits that refuse mistyped prices, prices scheduled by date, and a note when another seller lists the same item for less. Prices are never changed automatically in response. Named "Price rules" rather than Amazon's "Automate Pricing". `daily-jobs` runs the schedules and checks each day.

**Seller School (11 December 2026):** `#/learn` has eight short lessons (getting started, listing, pricing, stock, delivering, getting paid, tax and registering, reviews and complaints) linking to the tools that do each job. It describes only features the shop has; fees and the payout holding period show the same placeholders as the seller agreement. Ticks stay on the device. Named "Seller School" rather than Amazon's "Seller University".

**Earnings calculator (11 December 2026):** Seller Centre has a free calculator (`#/earnings`, `js/earnings-calculator.js`) comparing profit per order when Zed Supply arranges the courier, when the seller delivers and when the buyer collects, like Amazon's revenue calculator but without a warehouse option. It runs in the browser and keeps figures only if the seller asks. Commission stays a placeholder (`[COMMISSION RATE]`) that sellers can type over. Still to decide: whether a seller who delivers keeps the buyer's delivery fee (the calculator shows it only as a marked "what if").

**Still to consider:** staff with any role can read every account's email and phone. Narrowing this needs the admin pages to read through functions first.

## Fixed in this review

| Issue | Why it mattered | Fix |
| --- | --- | --- |
| Order and complaint references came from the clock, using only the last 6 characters | They repeated every ~25 days, so two orders could share a number, confusing tracking, complaints and refunds | 8 random characters from the browser's secure generator, without look-alike characters: about 850 billion possibilities (`newRef` in `js/main.js`) |
| The seller application and contact forms discarded what people typed while no form service was connected | Lost leads | They now offer "Send them on WhatsApp" with the details filled in. The card-number guard still runs first. |
| Scripts and stylesheet had no version | After an update, a visitor could get a mix of old and new files, causing errors | `?v=20261029` on every page, and on files loaded later. Change it on every page when releasing. |
| `?demo=1` showed sample sellers to anyone | Could confuse real customers after launch | `settings.allowDemo: false` turns demo mode off |

## Before launch (no server needed)

| Item | Where | Notes |
| --- | --- | --- |
| Delivery times by distance | `settings.delivery.estimates`, `cutoff` | Without them, buyers see "confirmed on WhatsApp" instead of dates |
| Delivery areas, times and costs; opening hours; team names and roles; seller fees | help centre and Seller Centre placeholders | Shown to buyers and sellers as `[ … ]` until filled in |
| Returns policy | help centre, `orderOptions.returns` | Interim; review with legal advice |
| Card payments | `paymentMethods` (`provider`, `enabled`) | Off until a licensed payment provider account is open |
| Form service | `FORMSPREE_ENDPOINT_HERE` in `help.html` and `js/main.js` | Optional now that forms fall back to WhatsApp |
| Advertising and analytics IDs | `js/ad-tags.js` | Google Analytics and Clarity are set; they load only after Accept (and not with Data saver on). Advertising placeholders are skipped safely |
| Real products, photos and sellers | `js/catalogue.js` | 600 × 600 photos of the real items; then set `allowDemo: false` |
| Demo image L041 | `assets/products/demo/L041-shapes.webp` | Corrected to a six-shape puzzle, with matching sample listing details |
| Release routine | every page | `npm run release`, then `npm test` and the browser tests |

## Self-service marketplace (needs a server)

These need the backend. They're listed in the order they depend on each other.

1. **Accounts and sign-in.** Sign-in by phone with a one-time code (SMS or WhatsApp), with buyer, seller and staff roles. Today an "account" is a name stored in one browser.
2. **API on the tested database.** Create, read and update for listings, orders, offers, reviews, complaints, addresses, cancellations, returns and seller locations.
   - The server must repeat the checks in `js/products.js` and never trust prices or stock sent from the browser.
   - Row-level rules must stop a seller seeing another seller's data.
   - The address-limit race shows why these rules belong in the database.
3. **Orders on the server.** The server should:
   - create the order and its reference, checking the reference is unused
   - recompute prices, deals, VAT and add-ons
   - reserve stock in the same transaction
   - notify the seller
   - drive the tracking timeline that is currently a fixed demo

   WhatsApp can stay as the conversation channel.
4. **Payments.** A licensed provider's API for mobile money and cards, with payment confirmations sent back by the provider (webhooks), reconciliation and refunds. Today payment is arranged by hand on WhatsApp.
5. **Notifications.** Automatic order, cancellation and complaint messages through the WhatsApp Business API, SMS or email. Today the buyer sends a pre-filled message.
6. **Back office for staff:**
   - verifying sellers
   - moderating listings, including the medicines rule
   - handling complaints, cancellations, returns and refunds
   - VAT figures for returns
7. **Photo storage.** Seller photos are now stored in the browser. They need server storage with size and type checks.
8. **Catalogue size.** The whole catalogue loads as one file, which is fine up to a few hundred products. Beyond that, search and listings need to come from the server, a page at a time.
9. **Search-engine visibility.** Product and category pages use `#/` addresses, which search engines don't index, and the sitemap lists 3 pages. A marketplace needs real product addresses (server-rendered or pre-built pages), product structured data and a sitemap of products.
10. **Security:**
    - HTTP headers from the host: Content-Security-Policy with `frame-ancestors`, HSTS, `X-Content-Type-Options`. A `<meta>` tag can't set these.
    - Rate limits and spam protection on sign-in, forms and complaints.
    - Secrets kept on the server, never in the website files.
11. **Personal data.** Encrypted storage and backups, retention periods, access logs and a way to export or delete a person's data. This supports the Data Protection Act 2021 obligations.
12. **Monitoring.** Error reporting from browsers and the server, uptime checks, and tested backup restores.
13. **Automated checks.** Run the JavaScript tests and the PostgreSQL migrations and tests (including `db/tests/concurrency.mjs`) on every push, for example with GitHub Actions and a PostgreSQL service.

## Backend: Supabase (free plan)

Review correction: migration 012 adds verified-contact account linking, removes privileged
access when an Auth identity is deleted, moderates product child-content edits, makes
public product photo paths immutable, and removes unnecessary whole-table privileges.
Migration 013 grants the table rights the security rules expect, which new Supabase projects
no longer give by default. Apply both migrations to the hosted project and enable email/phone confirmation in its
Auth settings before connecting real accounts. Local configuration changes do not change
the hosted project's settings. Staff and store access must be assigned by an administrator
after the person's identity has been verified; see `db/README.md`.

Zed Supply uses Supabase: managed PostgreSQL with sign-in, file storage and server functions. The website stays static and calls Supabase directly. The project is set up in `supabase/`.

**Done:**

- Migrations 001–010 are in `supabase/migrations`.
- Migration 010 adds:
  - sign-in linked to the `users` table, by phone, email or both
  - store members and staff
  - row-level security on every table
  - listing moderation
  - promotions, deals and vouchers
  - storage buckets for product photos and complaint files
- `supabase/seed.sql` loads departments, places and listing templates.

**Next:**

1. A server function that creates orders, and a skeleton for payment webhooks.
2. Sign-in and live data on the website.
3. Deployment.

Free plan limits to plan around:

| Area | Limit |
| --- | --- |
| Database | 500 MB |
| File storage | 1 GB |
| Data transfer | 5 GB a month |
| Monthly active users | 50,000 |
| Backups | None |
| Inactivity | The project pauses after a week without activity |
| Built-in email | Only a few messages an hour |

- Product photos stay small: 1 MB each at most, WebP preferred.
- Built-in email is too few for real sign-ups, so connect a free SMTP sender before launch.
- Phone codes need an SMS provider, which charges per message; email codes are free.
- Upgrade to a paid plan before taking real orders, for backups and to stop pausing.

**Keys and passwords:**

| Item | Where it can go |
| --- | --- |
| Project URL | Public: safe in the website |
| Publishable (anon) key | Public: safe in the website; row-level security is what protects the data |
| Database password | Never in the website or the repository |
| Secret (service_role) key | Never in the website or the repository; it ignores row-level security |

## Scale and reliability review (30 October 2026)

Checked against a large-store checklist (availability, consistency, security, checkout). Zed Supply is a static website on GitHub Pages's CDN with Supabase (managed PostgreSQL) behind it, on free plans. That suits the current size. The aim is to make checkout and data **correct** now and to move to bigger infrastructure only when traffic shows it's needed.

### Implemented foundations

Migration 014 prepares database functions; the storefront still uses local browser storage and WhatsApp checkout. Server checkout, verified sign-in, cart synchronisation and database search are not connected to the website yet. Stock reservation and server-calculated prices therefore apply only to orders placed through the future verified server endpoint. Guest retries must also be authorised by that endpoint; matching a phone number is not proof of ownership.

| Checklist item | How Zed Supply covers it |
| --- | --- |
| No overselling when many buy the last item | `app.place_order()` (migration 014) locks each product or variation row, checks stock and takes it in one transaction, in a fixed order to reduce deadlock risk. Stock can't go below zero. Tested with five buyers ordering the last item at once. Cancelling gives the stock back, once. |
| Charged once on double click or dropped connection | The order reference doubles as an idempotency key: sending the same order again returns the first one. Tested with the same order sent twice at once. The website's order link also ignores a second click. Payments must use the same reference as the provider's idempotency key (Stage 2). |
| Prices can't be tampered with | The database function works out prices, promotions (by province), deals, accepted offers, add-ons, vouchers and VAT from the database, excluding sellers marked as not VAT-registered. The browser sends only product, variation, quantity and choices. |
| Guest checkout | Orders can be placed without an account, with a name and phone number. The WhatsApp checkout needs no account already. |
| Carts on every device | `cart_items` keeps a signed-in buyer's cart. The website will sync it at sign-in (Stage 3). |
| Data security | HTTPS everywhere (GitHub Pages and Supabase). Sign-in by one-time code, so there are no passwords to store. Row-level security on every table, with tests for each role. Card numbers are never stored: the checkout warns if one is typed, and card payments will use a provider's hosted page. |
| API abuse | Supabase limits sign-in and code requests. Migration 014 limits how fast one account can post complaints, messages, reviews, offers, cancellations, returns and listings. |
| Input sanitising | The API uses parameterised queries, so SQL injection doesn't apply. The website escapes everything it shows (`esc()`), and the database limits text lengths. |
| Fast, light pages | WebP images sized for their slots, lazy loading, a CDN for every file, versioned files for caching. |
| Search that forgives typos | `search_products()` uses trigram matching on titles and tags ("solr panel" finds "solar panel"), with an index. Filters by colour, size, price, rating and condition already exist in the browser. |
| Indexes | Added the missing indexes that the security rules and joins use. |
| Graceful degradation | The storefront is static, so it keeps working if Supabase is down. Stage 3 must keep that: if the API fails, fall back to the WhatsApp order. |

### Planned

| Item | When |
| --- | --- |
| Payment idempotency and webhooks | Stage 2, with the payment provider. Store the provider's transaction ID with a unique constraint, so a repeated webhook can't credit an order twice. |
| Product pages search engines can read | Generate a static page and structured data (Product, Offer, AggregateRating) per product at publish time, plus a product sitemap. Needed once live sellers list products. |
| Error monitoring | Sentry's free plan for website errors; Supabase's built-in logs and query statistics for the database. |
| Automated tests on every push | A GitHub Actions workflow with a PostgreSQL service running the JavaScript, SQL and concurrency tests. |
| Load test | Before launch, a short k6 or Locust run against a copy of the project, never the live one. The free plan's limits will show first. |
| Backups | The free plan has none. Until upgrading, take a manual `npx supabase db dump` regularly and keep it off GitHub (the repository is public). |
| Project pausing | Free projects pause after a week without traffic. Upgrade before taking real orders. |

### Not needed at this size

| Item | Why not now | Revisit when |
| --- | --- | --- |
| Microservices | One managed database with small server functions is simpler, cheaper and has fewer ways to fail. Services can be split out later. | Separate teams own separate parts, or one part needs to scale on its own |
| NoSQL catalogue | PostgreSQL with JSONB already handles flexible product details, and one database keeps orders and stock consistent. | Catalogue reads outgrow PostgreSQL with caching |
| Redis cache, read replicas, auto-scaling | The static site is already on a CDN; Supabase handles the database. These cost money and add parts. | Database CPU stays high or queries slow down under real traffic (paid plans add replicas) |
| Elasticsearch or Algolia | PostgreSQL trigram search covers typos at this size, for free. | Tens of thousands of products, or search needs synonyms and ranking beyond tags |

## Marketplace features (1 November 2026)

Built after comparing with how Jumia, Takealot, Amazon and Jiji earn buyers' trust. Features that need an outside account are ready, but stay off until it exists.

| Feature | Status |
| --- | --- |
| Buyer protection: payment held until delivery is confirmed, then paid to the seller | Database and server functions done (migration 015, `daily-jobs`). Website shows it in demo mode. Switch on with `settings.buyerProtection` once payments go through a provider. |
| Mobile money prompt ("Pay now") | `start-payment` and `payment-webhook` done and tested. Needs a payment aggregator account covering MTN, Airtel and Zamtel, and its field mapping. |
| Seller trust signals | On product pages: rating, orders delivered, reply time, selling since. Live figures come from `seller_trust()`. |
| Cash on delivery limits | Database and checkout. Defaults: up to K1,500, after a first delivered order. |
| WhatsApp order and alert messages | Outbox and `send-notifications` done. Needs the WhatsApp Business Platform, approved templates and a budget per conversation. |
| Shareable product links | Share button (phone share sheet, or copy and WhatsApp). Link previews in WhatsApp and Facebook still need a page per product (see search-engine visibility). |
| Installable app, offline browsing | Manifest, icons and service worker done. |
| Back-in-stock and price-drop alerts, saved searches | Website (on this device) and database done. Messages once WhatsApp is on. |
| Lay-by | Database, checkout and help text done. Off: `settings.layby` and `shop_settings.layby_enabled`. |
| Bulk prices | Product model, product page, cart and server pricing done. |
| Pickup points | Database, checkout and help text done. Add partner shops to `settings.pickupPoints` and the `pickup_points` table. |
| Review photos, questions and answers | Website and database done, with a public `review-photos` bucket. |
| Frequently bought together | From sample links and orders on the website; from real orders with `bought_together()`. |
| Seller tools: spreadsheet upload, sales, low stock, questions, listing health | Seller Centre done. Performance score and payouts: `seller_performance()` and `seller_sales()`. |
| Staff back office | `#/staff` in demo mode. On the server, `staff_*` functions check staff rights and log every decision. |
| Bemba and Nyanja | The language menu and translation template are done. No translations are included: they need a native speaker, so the menu stays hidden until one is added. |
| Accessibility | axe-core (WCAG 2.1 A and AA) found no issues on 9 key pages in light and dark mode, after underlining footer links in sentences. |

