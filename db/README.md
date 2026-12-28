# Step 1: dynamic product schema and implementation review

Current review (1 November 2026): migrations 014–015 already implement server-side
checkout and payment recording; the old design notes below describe earlier work.
The website still has an empty `settings.api` and browser-only accounts, so the
customer interface is not connected to those services. Migration 016 adds durable
notification claims and must precede deploying the updated sender. See
[the current marketplace assessment](../MARKETPLACE-REVIEW.md).

Review date: 28 October 2026. The website is HTML/CSS/vanilla JavaScript on static hosting. PostgreSQL is a **proposed Phase 2 database**, not a connected production service. No migration was applied to a live database during this review.

## Database design

The design uses typed columns for common filters, JSONB for flexible specifications, and relational rows for inventory, offers and verified purchases.

| Entity | Data and relationships |
| --- | --- |
| `products` | Seller, department, brand, manufacturer, measured size and unit, age classifications, JSONB `specs`, fixed price, pricing mode, minimum/maximum offer price, cached rating average/count/breakdown |
| `product_options`, `product_option_values` | Named axes and values; colours have a name and hex code; measured sizes have a numeric value and unit |
| `product_variants`, `variant_option_values` | SKU, quantity, optional price/image per combination; every selected value belongs to the same product; exactly one value per axis |
| `product_components` | Included items or optional add-ons with a required nonnegative price |
| `price_commitments` | Buyer, product/variant, quantity, amount, seller-range snapshot, status, expiry and response time |
| `orders`, `order_items`, `order_item_addons` | Buyer identity, purchased variant, accepted commitment where applicable, and prices at purchase time |
| `reviews` | Product, buyer and delivered order item; 1–5 stars, title/body and timestamps; one review per buyer per product, linked to a delivered order item |
| `attribute_templates` | Category-specific fields and permitted units for the seller editor; server-side template data still needs importing from the catalogue |

```mermaid
erDiagram
  departments ||--o{ products : groups
  departments ||--o{ attribute_templates : configures
  products ||--o{ product_options : has
  product_options ||--o{ product_option_values : offers
  products ||--o{ product_variants : stocks
  product_variants ||--o{ variant_option_values : selects
  product_option_values ||--o{ variant_option_values : identifies
  products ||--o{ product_components : includes
  products ||--o{ price_commitments : receives
  users ||--o{ price_commitments : submits
  users ||--o{ orders : places
  orders ||--o{ order_items : contains
  products ||--o{ order_items : purchases
  product_variants ||--o{ order_items : selects
  price_commitments ||--o| order_items : redeems
  order_items ||--o{ order_item_addons : selects
  product_components ||--o{ order_item_addons : identifies
  order_items ||--o| reviews : verifies
  users ||--o{ reviews : writes
  products ||--o{ reviews : aggregates
```

Money uses `numeric(12,2)` in ZMW. Fixed and commit pricing remain separate; the buyer's offer is not an automatically accepted sale. Included components cannot acquire an add-on price. Add-on price snapshots are separate from the base `order_items.unit_price_zmw`; API mapping must not count them twice. The browser currently stores its combined unit price, so it needs an explicit adapter when backend orders are implemented.

## Migration order

Apply once, in order, using a migration runner or `psql -v ON_ERROR_STOP=1`:

1. `supabase/migrations/20261029000001_core.sql`
2. `supabase/migrations/20261029000002_attributes_reviews_commit_pricing.sql`
3. `supabase/migrations/20261029000003_integrity_hardening.sql`
4. `supabase/migrations/20261029000004_product_details.sql`
5. `supabase/migrations/20261029000005_units_and_photos.sql` (adds enum values outside a transaction first, then the rest in one transaction)
6. `supabase/migrations/20261029000006_orders_aftersales.sql`
7. `supabase/migrations/20261029000007_subcategories.sql`
8. `supabase/migrations/20261029000008_address_limit_lock.sql`
9. `supabase/migrations/20261029000009_locations.sql`
10. `supabase/migrations/20261029000010_supabase_auth_security.sql` (needs Supabase's `auth` and `storage` schemas; locally, run `db/tests/supabase_stub.sql` first)
11. `supabase/migrations/20261029000011_advisor_fixes.sql` (from Supabase's security advisor: trigger functions can't be called through the API, helpers get a fixed `search_path`)
12. `supabase/migrations/20261029000012_review_security.sql` (verified account linking, privilege revocation on identity deletion, child-content moderation, immutable public photos and restricted table privileges)
13. `supabase/migrations/20261029000013_api_grants.sql` (table rights for the API roles: new Supabase projects grant none by default)
14. `supabase/migrations/20261030000014_checkout_integrity.sql` (server-side order placement with stock locking and repeat protection, guest orders, carts per account, posting limits, typo-tolerant search, missing indexes)
15. `supabase/migrations/20261101000015_marketplace_features.sql` (payments and seller payouts held until delivery, pay on delivery limits, lay-by, bulk prices, pickup points, notification outbox, stock and price alerts, saved searches, review photos, questions and answers, seller trust and performance, bought together, staff actions with an audit log)
16. `supabase/migrations/20261101000016_notification_leases.sql` (persistent notification claims, crash recovery, retry limits and restricted claim execution)
17. `supabase/migrations/20261101000017_storefront_api.sql` (RLS-aware catalogue pages, indexed search, quote rollback, expected-total checks and VAT verification guard)
18. `supabase/migrations/20261101000018_fulfilment_support.sql` (private shipment evidence, per-seller delivery events, account-owned support requests and staff escalation/assignment)
19. `supabase/migrations/20261101000019_payment_attempts.sql` (durable payment requests, immutable settlement references and reconciled refund ledger)

The new migrations have been exercised only on an isolated local test database.
Apply 017–019 together before deploying the new frontend/handler integration; see
[staging and activation instructions](../INTEGRATION-READINESS.md). `connected.sql`
adds ownership, quote/stock rollback, evidence, escalation, payment-attempt and refund checks.

Migration 012 creates the application account only once a phone or email is confirmed.
Existing ordinary buyer records can then be linked; records with staff or store access
require staff assistance. For a new staff member or store operator, first confirm their
Auth identity (an Auth invitation can be used), then assign `is_staff` or `seller_members`
through a trusted administrator. Never grant privileges to an unlinked contact record.
Deleting an Auth identity revokes staff and store membership while preserving order history.
The migration also unlinks unverified accounts previously linked by 010 and revokes their
privileges; audit any such historical links before restoring access.

Product photos use immutable storage paths: upload a fresh filename, update the listing
reference, and have staff approve it. Sellers cannot overwrite or delete public objects;
orphan cleanup belongs to a trusted server process. Relevant product child-row changes
return active listings to pending; variant price and stock changes stay live.
Enable email and phone confirmation in the hosted project's Auth settings too:
`supabase/config.toml` configures the local stack and does not itself update hosted settings.

Migration 013 grants the table rights the row-level security rules expect. On the Zed Supply project, new tables in `public` give the API roles only TRUNCATE, REFERENCES and TRIGGER (and MAINTAIN), so after 010 signed-in users could read nothing and server functions could write nothing. Every future migration that adds a table must grant its rights explicitly. `db/tests/supabase_stub.sql` now copies these defaults, so the tests catch a missing grant.

Then load the reference data with `supabase/seed.sql`, generated from js/catalogue.js by `node db/seed.cjs`: department groups, departments, subcategories, provinces, towns, listing templates and any delivery estimates set in `settings.delivery.estimates`. Run the generator again after changing those settings. Applying the file again is safe: it updates rows in place.

### Staging catalogue

From the staging checkout, confirm that the Supabase link matches the public
project URL in that checkout's `js/catalogue.js`. After applying all migrations, run
the following files in order, in the staging SQL Editor or with
`npx supabase db query --remote=<staging-ref> -f <file>`:

1. `supabase/seed.sql` loads the reference rows. The migration-only
   `supabase db push --linked` step in the staging setup does not load this file.
2. `db/staging-products.sql` creates the four fictional stores and all 81 local
   sample listings from demo mode, including the original 55. Load it only in
   staging. Rerunning it preserves stock, prices, listing status and variants
   changed during rehearsals.

Run `node db/staging-seed.cjs` to regenerate the SQL after editing
`js/catalogue-sample.js`. Deploy the product artwork under `assets/products/`
with the staging storefront. The connected catalogue serves the sample listings
without demo mode. The two overseas samples require demo mode with
`chinaOrdering` enabled because connected listings use ZMW and local fulfilment.
The fixture stores have no logins. Use a rehearsal seller's own store to test
seller permissions and listing approval.

### Staging sample activity (for the analytics)

`db/staging-activity.sql` fills staging with 180 days of fictional activity for the four sample
stores, so the admin analytics and the sample stores' Store insights have figures to show:
about 120 buyer accounts that can't sign in, roughly 1,000 orders in every state, payments by each
method, lay-by deposits, cancellations, refunds, returns, seller payouts, parcels with promised
dates, reviews, complaints and daily product views. Dates are relative to the day it runs.

- Load `supabase/seed.sql` and `db/staging-products.sql` first; it refuses to run without the
  sample stores, so it can't fill production by mistake, and it refuses to run twice.
- Nothing is sent: the messages that new orders queue are deleted in the same transaction.
  Guest phone numbers start `+260000`, which no real phone uses.
- Every row is marked (buyers `@sample.invalid`, orders `ZS-FK…`, complaints `ZC-FK…`, payments
  from provider `sample-seed`). `db/staging-activity-remove.sql` takes all of it out again, and
  clears the view counts of the `staging-sample-` listings. To move the dates up later, run the
  removal file, then the activity file.
- Run them in the staging SQL Editor, or from the staging checkout with
  `npx supabase db query --linked -f db/staging-activity.sql`.
- `npm run preview:data` checks both files on a throwaway local database and rebuilds the practice
  admin's analytics figures (`tests/browser/admin-preview-analytics.json`) from them.

Migration 004 adds optional item condition, required notes for non-new items, validated feature bullets and additional category-template fields. Extra variation axes use the existing custom-option relationships. See [the detailed product brief](../PRODUCT-FEATURES.md) for frontend field mapping and acceptance criteria.

Migration 005 adds units for storage (MB, GB, TB), battery capacity (mAh, Ah), power (W, kW), energy (Wh, kWh), voltage (V), plus cl, oz, lb and ft, and a `product_images` table for up to six extra photos per product. It also scales a buyer's offer range to a variation's own price, matching the browser.

Migration 006 adds what checkout and after-sales need: saved addresses, the delivery address copied onto each order, preferred delivery day and time, gift options, VAT (with a per-seller registration flag and TPIN), cancellations, returns with refunds, and complaints with a message thread, attachments and a per-seller count of upheld complaints.

Migration 007 adds department groups, subcategories and a subcategory on each product, which must belong to the product's own department. The rows come from `departmentGroups` and `departments` in js/catalogue.js.

Migration 008 makes the 10-address limit hold when two addresses are saved at the same moment, by locking the buyer's row before counting. The concurrency test found the gap in 006: two simultaneous saves each counted 9 and both went through.

Migration 009 adds provinces and towns (with centre coordinates for matching a device position to the nearest town), seller stock locations with collection details, the provinces a seller delivers to, delivery estimates by distance, and delivery or collection on orders. Buyers' exact positions are never stored, only their town and province.

Migration 010 prepares the database for Supabase:

- **Accounts.** After migration 012, a confirmed phone or email creates a `users` row. An ordinary buyer added earlier with the same verified contact is linked rather than duplicated; privileged accounts require staff assistance. Supabase's phone format is converted to E.164. `seller_members` says who runs each store, and `is_staff` marks Zed Supply staff.
- **Row-level security on every table.** Signed-out visitors can only read the public catalogue: active listings, published reviews, stores, places and promotions. Signed-in users can also read and write their own rows. Store members manage their own store, listings, promotions, deals and photos.
- **What the browser can't do.** Orders are never created from the browser; a server function will check prices, VAT and stock. Nobody can write the rating cache, set themselves as staff, verify a store, read voucher codes or decide a refund.
- **Listing moderation.** New listings wait as `pending` until staff publish them. A change to an active listing's wording, category or photo sends it back for review; price and stock changes stay live.
- **Photo storage.** `product-images` is public, 1 MB per photo, and each store uploads only into its own `<seller id>/` folder. `complaint-files` is private, 5 MB per file, and only the buyer and staff can open it.
- **Promotions, deals and vouchers.** Their tables mirror js/catalogue.js.
- **Integrity checks.** The checks from 001–009 run with the owner's rights, so they still see every row they need under row-level security.

Migration 003 corrects committed migration 002 without rewriting migration history. Existing invalid prices, mixed-product options or incomplete combinations abort the transaction. Existing offers are backfilled from the current seller range; if historical terms differ or the product no longer has a range, reconcile those records from authoritative order/offer history before migrating. Do not guess historical prices.

Save a variant matrix in one transaction. Supply `product_id` on option values and junction rows. `combo_key` is the selected option-value IDs sorted numerically and joined with `-`; deferred checks validate the completed graph at commit. The frontend's label-based key is only an in-memory identity and is not this database key.

Retain variants and option values referenced by historical orders. Mark discontinued variants inactive; do not delete their identities to reshape the catalogue. Changes to the set of axes after purchases require an explicit product-versioning policy in the backend.

The new rating trigger applies deltas to the product row instead of recounting an independently visible reviews snapshot. A buyer has one review per product, so repeat purchases can't skew the rating; after buying again they edit their existing review instead of adding one. Inserting, editing, hiding, restoring and deleting a review updates its cached average, count and five rating buckets atomically. API roles must prohibit clients from writing cached fields directly. Native multi-session concurrency testing remains required before deployment.

## Compliance review

| Requested step | Finding |
| --- | --- |
| 1. Schema and migrations | Present, hardened in 003, and executed with regression fixtures in PostgreSQL 18.6 through PGlite 0.5.12. Native PostgreSQL 15 compatibility and multi-session races were not executed here. |
| 2. Backend API endpoints | **Not implemented.** `ZSProduct.listings(...)` is an in-browser localStorage helper, not HTTP endpoints, authentication, authorization or shared persistence. |
| 3. Seller dashboard | Browser prototype supports optional category-suggested fields, colour/size plus two custom choice axes, per-variant SKU/stock/pricing, condition notes, features, age checkboxes, components/add-ons and the offer toggle. Records remain local. |
| 4. Buyer product page | Browser prototype includes swatches, sizes, add-ons, offer controls, rating distribution and a scrollable review list. Prices and cart choices are local. Verified-purchase enforcement and cached review aggregates are only in the proposed database. |

Corrected in this review:

- SQL NULL loopholes in conditional pricing checks and non-finite prices.
- Cross-product variant references, incomplete axis selections and manually inconsistent combination keys.
- Offers edited after creation or redeemed before acceptance, by another buyer, at a different price/quantity, or more than once.
- Included components selected as priced optional add-ons, or wrong add-on prices.
- Race-prone review recounts and missing cache consistency checks.
- Frontend whole-Kwacha rounding, malformed stock counts, invalid measured option sizes, colliding automatic SKU prefixes and loss of variation images during edits.
- Offer controls that became stale when switching to a differently priced variation, missing review headlines and local cart quantities exceeding known variant stock.
- Variant-photo changes targeting the fallback icon instead of the actual product photo, including restoring the base photo and respecting data saver.

## What remains before production

Migration 010 now ties each Supabase sign-in to a `users` row and enforces seller and buyer ownership with row-level security. Still to do:

- A server function that creates orders: it reprices the cart, applies VAT and vouchers, and reserves stock.
- Payment webhooks.
- Connecting the website to Supabase, including sign-in.

Recompute all prices, discounts and add-ons on the server. Reserve/decrement stock in the same transaction as checkout with row locks and idempotency keys; browser checks cannot prevent concurrent overselling. Expire stale pending offers. Protect historical order rows and accepted terms through narrowly granted server roles, and make order/add-on snapshots immutable after confirmation.

The review form still allows explicitly unverified browser-only feedback and stores it per device/product, not per authenticated purchase. It therefore does **not** yet fulfil the verified-purchase review workflow. Wire it to the reviews endpoint before calling that workflow complete. Browser filters now cover colour, age, equivalent measured sizes, manufacturer, brand, condition, price, rating and offer eligibility. Server equivalents remain to be implemented.

Suggested next-step routes (design only, not implemented):

- `POST /api/seller/products`, `PATCH /api/seller/products/:id`, `GET /api/products/:id`
- `GET /api/departments/:id/attribute-template`, `GET /api/products` with validated filters
- `POST /api/products/:id/commitments`, `PATCH /api/seller/commitments/:id`
- `GET /api/products/:id/reviews`, `POST /api/order-items/:id/reviews`, `PATCH /api/reviews/:id`

## Reproducible checks

Run `node --test tests/*.test.cjs` for the JavaScript tests. For SQL, use an isolated, empty database:

1. Run `db/tests/supabase_stub.sql`.
2. Apply all fifteen migrations in order, without the seed.
3. Run the other `.sql` files in `db/tests/` with `psql -v ON_ERROR_STOP=1 -f <file>`.

`handover.sql` covers migration 024: a private handover code issued with every order, readable only by the buyer, entered by the rider or seller to record delivery or collection without photo evidence, the order delivered once every store has handed over, and the lock after five wrong codes. `trade.sql` covers migration 023: trade listings (selling units, minimum orders, multiples, up to 9,999 per line), bulk prices for trade quantities, orders flagged for a truck quote, and business details on accounts and orders. `applications.sql` covers migration 022: seller applications, privacy between applicants, staff review, requests for more information, approval opening the store with the applicant as owner, withdrawal and the monthly limit. `team.sql` covers migration 020: store team invitations, what each role (owner, manager, listings, dispatch, finance) can read and change, keeping at least one owner, expiry, the team size limit and the team and staff logs. `marketplace.sql` covers migration 015: bulk prices, pickup points, pay on delivery limits, lay-by deposits and expiry, payments recorded once from repeated webhooks, payouts held until delivery and while a complaint is open, notifications, alerts, saved searches, review photos, questions and answers, seller figures, bought together and the staff functions. `functions.mjs` runs the server function handlers against the database (`npm install --no-save pg`, then `node db/tests/functions.mjs`). `checkout.sql` covers placing orders on the server: prices, promotions by province, deals, offers, add-ons, vouchers, VAT, stock, repeated references, guest orders, cancellations returning stock, carts, posting limits and search. Never run the stub on the Supabase project. `rls.sql` signs in the way the API does, as a visitor, two buyers, two sellers and staff, and checks what each can read and change. For concurrency, run `npm install --no-save pg` then `node db/tests/concurrency.mjs` against that database (never one holding real data): it interleaves live connections to check the rating cache, one open offer per buyer, single redemption of an accepted offer, the address limit, five buyers ordering the last item at once, and the same order sent twice at once. The SQL tests roll back their fixtures. `integrity.sql` and `product_details.sql` cover invalid data, purchase links, review aggregates, conditions, features and custom options. `aftersales_categories.sql` covers migrations 005–007: the new units, extra photos, offer ranges scaled to a variant's price, saved addresses, order snapshots, cancellations, returns, complaints and subcategories.

Latest check, for migration 015 (1 November 2026), on native PostgreSQL 18.6 rebuilt from empty:

- The stub, all fifteen migrations and all seven SQL test files passed.
- The concurrency tests, the three server function tests against the database, and all JavaScript tests passed, including the handler tests.
- With the payout cancellation trigger removed, or pay on delivery opened to first-time buyers, `marketplace.sql` failed as expected.

Earlier check, for migration 014 (30 October 2026), on native PostgreSQL 18.6 rebuilt from empty:

- The stub, all fourteen migrations and all six SQL test files passed.
- All six concurrency tests and all 27 JavaScript tests passed.
- With the row lock and the stock check removed, five simultaneous buyers all "bought" the last item and stock went to −4, and the concurrency test failed as expected.
- After the review follow-up, `checkout.sql` also covers sellers who aren't VAT-registered (left out of VAT whether prices include it or not), guests unable to use saved addresses, products whose variations are all inactive, and a guest reference reused with another phone number. Everything above was re-run after it, including the concurrency tests, and each migration also applied when run as one transaction.

Earlier check, for migrations 012 and 013 (29 October 2026), on native PostgreSQL 18.6 with the stub copying the project's default grants:

- The stub and all thirteen migrations applied, and all five SQL test files passed.
- All four concurrency tests and all 27 JavaScript tests passed.
- The row-level security tests failed without 013, the photo-moderation trigger or the TRUNCATE revoke, as expected.
- An upgrade fixture created before 012 confirmed that previously linked unverified identities lose inherited staff and store access.
- The row-level security suite covers confirmation, rejection of privileged links, identity deletion, photo moderation (including variant photos), public photos that can't be overwritten, rejected truncation, the new table rights, and an email change keeping the phone on file.

Earlier check, for migration 010 (29 October 2026), on the same native PostgreSQL 18.6 server, with the database rebuilt from empty:

- The stub, all eleven migrations and all five SQL test files passed.
- Each migration file also applied when run as one transaction, as the Supabase CLI may run it.
- The seed applied twice without error.
- With the address policy loosened, or the listing guard removed, `rls.sql` failed as expected.

Earlier check (29 October 2026), on a native PostgreSQL 18.6 server (Windows, port 5432) in a dedicated `zedsupply_test` database rebuilt from empty: all nine migrations applied cleanly, all four SQL test files passed, and all four concurrency tests passed; all 26 JavaScript tests passed under Node.js 26. The same migrations and SQL tests also passed in PGlite 0.5.13. Deliberately broken copies of the new SQL tests failed as expected, so they are not passing trivially. The concurrency test found the address-limit race fixed by migration 008, and `locations.sql` found that a collection point could be saved without an address, fixed in 009 before release.

References: [PostgreSQL CHECK semantics](https://www.postgresql.org/docs/16/ddl-constraints.html), [transaction isolation](https://www.postgresql.org/docs/16/transaction-iso.html), [PGlite test engine](https://pglite.dev/docs/).
