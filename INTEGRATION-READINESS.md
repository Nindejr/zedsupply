# Connected marketplace implementation and activation

Updated 7 November 2026. Integrations were built while live activation stays disabled
(`settings.api.enabled: false`). The hosted project has migrations **001–044** applied and the
server functions deployed; the website still orders through WhatsApp until the staging
rehearsal below passes and the owner approves activation. Follow the `supabase/migrations`
folder (every file, in name order) and `npm run check:launch`, not a fixed range in this note.

## Status of the five priorities

| Priority | Implemented in the repository | Still required to activate |
| --- | --- | --- |
| Verified accounts and checkout | Supabase email OTP, server-confirmed contact identity, tab-scoped session and refresh, account-owned orders, server catalogue mapping, quote-before-order and expected-total rollback. Client prices/user IDs do not authorize checkout. | Apply migrations 017–019 after 016, configure hosted Auth/email delivery, test against staging, supply public configuration and approve activation. |
| Payments, reconciliation and refunds | Stable server payment-attempt references, duplicate/uncertain-attempt protection, verified-account authorization, ZMW/cents validation, immutable payment references, refund ledger with replay/amount checks, full-refund state and unpaid-payout blocking. | Select a provider, implement its actual adapter, validate callbacks/signatures, collection/refund/settlement APIs, idempotency semantics and sandbox outcomes. Generic mapping is a test contract, not a completed provider integration. |
| Delivery and support | Seller/staff fulfilment form, append-only per-seller shipment events, legal transition checks, private proof uploads, complete-order delivery only after all sellers' parcels complete, buyer timeline, account-owned support requests, escalation and staff assignment queue. | Confirm couriers, delivery prices/coverage, receipt-evidence procedures, support ownership and response commitments. Automated courier feeds and full return-label/reverse-logistics integration remain to be connected. |
| Business/policy/VAT | Explicit unverified business settings, VAT display disabled outside demos pending verification, server quote guard for unverified VAT configuration, and `npm run check:launch`. | Actual legal name/address/hours, approved delivery/returns policies and verified VAT status/TPIN. Values cannot be inferred from a logo or a sample catalogue. |
| Crawlable URLs and search | Generated `shop/` department/product HTML, canonical/Open Graph/product metadata, sitemap, sample exclusion, stale-generated-product retirement, indexed server search with bounded cursor pagination. | Approved real product data and a scheduled build/update process; richer server facets and search ranking measurement remain future work. |

## Safe defaults

- `settings.api.enabled` is **false**; URL and publishable key remain empty.
- `settings.payments.prompt` and `contractValidated` remain **false**.
- `PAYMENT_CONTRACT_VALIDATED` must be exactly `true` on the server before
  payment prompts or webhooks are accepted, in addition to provider secrets.
- VAT registration is not asserted for the live storefront. Demo mode retains
  explicitly fictional tax examples. Backend `shop_settings.vat_registration_verified`
  must be reviewed alongside `vat_registered`; quotes and new expected-total
  checkout reject unverified registered-tax settings.
- Buyer protection, lay-by and unsupported payment methods remain disabled
  outside previews. No production guarantee was enabled.
- Server mode ignores prototype profiles and listing overrides. Prototype
  reviews, questions, alerts, address management and unconnected seller/staff
  management are not represented as connected services.

`npm run check:launch` currently exits unsuccessfully by design and identifies
missing business facts and activation prerequisites. Passing it later verifies
configuration completeness only, not hosted security or operational readiness.

## Staging setup

1. Create a **separate staging project** and apply every file in `supabase/migrations`, in name
   order (currently 001–044), then deploy the server functions: `npx.cmd supabase functions
   deploy place-order start-payment payment-webhook send-notifications daily-jobs courier-quote
   courier-webhook ai-assist`. The free set-up (Cloudflare Pages and a second free Supabase
   project) is described step by step in `STAGING.md` on the `staging` branch. Never edit or rerun a migration that a hosted project has already applied;
   add a new one instead.
2. Configure confirmed email sign-in, an approved sender/SMTP service, hosted
   sign-in limits and appropriate abuse protection. Set the email template to
   include the one-time `{{ .Token }}` code expected by the UI. Supabase locks the templates
   while the project uses its built-in sender, so this needs your own SMTP service. Until then
   only the admin can sign in, using the emailed link: add `https://<site>/admin/**` to
   Authentication → URL Configuration → Redirect URLs, and set the Site URL. The shop's buyer and
   seller sign-in still needs the code. Confirm the allowed site/redirect settings. [Supabase passwordless email documentation](https://supabase.com/docs/guides/auth/auth-email-passwordless)
3. In staging, set `settings.api` to the hosted project URL and **publishable** key
   and `enabled:true`. Never put a secret/service-role key in website files.
   Review the matching backend tax/business configuration with verified facts.
4. Run the **staging rehearsal** below with four real accounts. Don't set `settings.api.enabled`
   on the production site until every line passes; the code's safety checks are only proven
   against real hosted Auth, row-level security and functions there.
   For sample catalogue coverage, follow the [staging catalogue load order](db/README.md#staging-catalogue).
5. Test actual private proof uploads as an operator. A completed shipment needs
   an object in the private `delivery-proofs` bucket; a filename alone is not
   accepted. Uploads use fresh, immutable names. Define evidence retention,
   validation/scanning and orphan cleanup before opening this feature to sellers.
6. Validate the provider contract in its sandbox before setting payment flags.
   Unknown payment attempts are deliberately not retried automatically. Reconcile
   with the provider before marking them failed or confirmed. Staff close a
   prompt that never settled with `staff_close_payment_attempt(attempt, note)`,
   which is logged and can only mark it failed; only the provider's webhook
   confirms money. A webhook that doesn't echo the attempt `reference` settles
   the order's one pending request of the same amount. The current UI
   blocks payment while a delivery fee is unconfirmed. No automated fee-acceptance
   or courier-rating integration has been invented.
7. Connect the provider's confirmed refund events to `app.record_refund()` via a
   trusted server process. The browser cannot execute it. Refund-event records
   represent reconciled evidence; inserting a record does not send funds. Test
   partial/full refunds, duplicate/out-of-order callbacks, payouts and discrepancies.
   Accounting for previously paid-out seller funds still needs an operational process.
8. Confirm policy and company facts, configure support owners/response hours, set
   `allowDemo:false` for the real launch and run configuration, browser, database
   and operational checks before enabling production.

## Admin panel and staff roles

The admin panel is at **`/admin/`** (My Account shows staff an "Admin panel" button). It is a
separate page from the shop: only this site's own scripts, data only to Supabase, no analytics
or advertising, hidden from search engines and never served from the offline cache. Migrations
029 and 030 add what it relies on; both are applied to the hosted project. The
shop's older staff screens are retired: their addresses open the matching admin section.

Migration **031** is applied to the hosted project. It serializes staff-role changes so two owners cannot both step down at the same time
and leave the shop without an owner. The regression fails on 030 and passes on 031. Listing
moderation now shows the product photo with a link to its original, and explains missing or
broken photos. Pending admin reads are invalidated when staff sign out.

Migration **032** is applied to the hosted project. It adds:
- **Vouchers in the admin panel.** The catalogue role creates and changes vouchers, and finance can see how each is used. A voucher takes off either a percentage, optionally capped, or a whole-kwacha amount, with a minimum spend and dates. It can be limited to a number of uses in total and per buyer, counted by account or by phone number for guests. Uses come only from orders that weren't cancelled. The voucher row is locked while an order uses it, so two orders can't both take its last use.
- **Voucher check in the cart.** In connected mode the cart asks `voucher_check` what a code takes off. It checks one exact code, for signed-in buyers only, so codes can't be listed. The order is checked again when it's placed.
- **Sales on the Dashboard.** Finance and operations see sales by day for 7, 30 or 90 days, with a table and a CSV, plus the best-selling products, departments and payment methods.

Migration **044** (seller tools review) is applied to the hosted project. It restricts seller TPINs to the catalogue staff RPC, removes saved TPIN values from verification logs, and protects scheduled-price restoration and rival alerts. Alerts the system closes (no longer true, or alerts switched off) are marked `auto_closed`, so the same undercut is raised again if it comes back; only the seller's own Dismiss keeps it quiet. Apply it together with storefront release r47, which reads the new RPC in Admin → Listings: the old admin page reads `sellers.tpin` directly, which 044 no longer allows.

Migration **043** (seller tax) is applied to the hosted project. Following ZRA's VAT Guide 2023 (part 9, supplies through agents), each store is the seller of its goods and accounts for its own VAT; Zed Supply is the agent and owes VAT only on its commission once registered. 043:
- makes `sellers.vat_registered` default to false, switches VAT off for any store marked VAT-registered without a TPIN, and adds a check (`sellers_vat_needs_tpin`) so VAT can't be on without one;
- adds `sellers.tax_checked_at` and `staff_set_seller_tax(sid, tpin, vat_registered)` for catalogue staff (logged as `verify_seller`), with a TPIN and VAT control on each store in Admin → Listings → Sellers.
Receipts now always say they aren't tax invoices: tax invoices from VAT-registered suppliers come from ZRA Smart Invoice, which isn't connected.

Migration **042** (price rules) is applied to the hosted project, and `daily-jobs` is redeployed to run `app.apply_price_schedules()` and `app.check_rival_prices()`. It adds, for stores with the listings role, through `#/pricing`:
- a lowest and highest price per product (`price_rules`); a trigger refuses any price outside them, so a mistyped price never goes live;
- prices scheduled by date (`price_schedules`), at most 90 days ahead and 10 per product, never overlapping. A dated sale restores the old price the day after it ends, unless the seller changed it meanwhile; a schedule with no end date is a lasting change;
- a note when another seller lists the same item (same `match_key`) for less (`price_alerts`), one open note per product, closed automatically when it no longer holds. Nothing is repriced in response: each seller sets their own prices, which keeps clear of coordinated pricing. Dismissed notes are purged after 90 days.

Migration **041** (order safety) is applied to the hosted project. It tightens 040:
- an order with a mobile money prompt still unsettled can't be cancelled instantly; the buyer asks, and staff can't approve until the payment is resolved;
- cancellation requests and approvals are accepted only while the order is placed or confirmed, using the same order lock as payments and shipments;
- the shared tracking page shows only each courier update's status and time, not the courier's text, location or tracking number, so nothing outlives the link's expiry or the buyer's "Stop sharing";
- cancellation reasons are limited to 200 characters.

Migration **040** (contact, cancelling and tracking, ideas from Yango) is applied to the hosted project. It:
- stops sellers reading whole order rows (receipt email, TPIN, notes). Stores list their orders through `seller_orders` in Store fulfilment, and open the buyer's name, phone and address with `seller_order_contact`, only from the shop's confirmation until 3 days after delivery. Each look is recorded in `buyer_contact_views` (owner only, kept a year);
- lets buyers see whether cancelling is instant (placed and unpaid), needs approval (paid or confirmed) or too late (on its way or delivered), with `cancel_options` and `cancel_my_order` on the order page. Instant cancels return the stock and are recorded as approved cancellations; requests go to staff as before;
- adds a tracking link buyers can share once the parcel is on its way (`order_tracking_link`, page `#/track/<link>`, public `track_parcel`). It shows progress only and stops working 2 days after delivery or when the buyer stops sharing; daily-jobs clears old links.

Migration **039** (guest order phone keys) is applied to the hosted project. The guest order limit now counts one phone number however it is written (`+260 97…`, `260 97…`, `097…`), so changing the format no longer gets round the 10-a-day limit. An index keeps the count quick.

Migration **038** (data protection) is applied to the hosted project, and `daily-jobs` is redeployed. It:
- stops the public API from showing who wrote a review or question (`reviews.user_id`, `order_item_id`, `product_questions.user_id`);
- makes shop settings owner-only (admin Settings reads them through `staff_shop_settings`);
- limits the staff log to each person's own entries (the owner sees all), matching the Audit log page;
- removes the policy that let any staff member edit any listing directly and unlogged (moderation stays in `staff_moderate_listing`);
- adds `my_data` (download a copy) and `delete_my_account` (type DELETE) for signed-in people, shown as "Your data" under My Account. Deleting empties the account, removes addresses, reviews, saved items and the sign-in, and keeps orders for the legal period. Staff, store team members, and anyone with an order on its way or an open support request are asked to finish those first. `account_deletions` records each one for the owner, including whether the sign-in was removed;
- limits guest orders to 10 a day per phone number;
- adds `app.purge_expired`, which daily-jobs now runs: sent messages after 180 days, AI request records after 90 days, and delivery quotes a week after they expire.

Migration **037** (browsing on the server) is applied to the hosted project. It adds `catalogue_browse`, which applies a department page's or search's subcategory, in-stock filter and sort (price low to high, high to low, or rating) across every listing. It pages with a marker that includes the price or rating, so the next page carries on in order. The connected shop uses it; until it's applied, the shop falls back to filtering one page at a time and says so.

Migration **036** (listing reports and on-time delivery) is applied to the hosted project. It adds:
- **Report this listing.** Every product page has a "Report this listing" form: fake or counterfeit, prohibited, unsafe, misleading, wrong department, or something else. Signed-in buyers' reports go to the new "Reported by buyers" list in admin Listings (catalogue role). There staff can pause the listing and close the report, or dismiss it, and each decision is logged. Each person can have one open report per listing and send up to 10 reports a day. Without the connected shop, the report opens WhatsApp.
- **On-time delivery in each seller's record.** `seller_trust` adds the share of the seller's parcels delivered by their promised day, over the last 180 days. It's shown on product pages only from 5 judged parcels. Connected product pages now show the server's record (rating, orders delivered, reply time and on-time delivery) instead of figures counted in the browser.

Migration **035** (late-delivery credit) is applied to the hosted project, with `daily-jobs` and `send-notifications` redeployed. It adds:
- **A promised day for each parcel.** It's recorded when the order is placed: the parcel's most working days, counted on Zambian time, skipping closed days. Orders after the cut-off hour, 14:00 by default, count from the next working day, matching the dates the shop shows.
- **A daily credit check.** `daily-jobs` checks confirmed parcels that missed that day: not delivered by its end, going by the courier's record or the handover. Each earns the buyer a one-use voucher worth 7% of that parcel's delivery fee. It's rounded to the kwacha, at least K1, and valid for 90 days.
- **Who can use it.** The voucher works only for the buyer's account, or a guest's phone number. Personal credits stay out of the staff voucher list.
- **How the buyer finds out.** By WhatsApp (template `late_delivery_credit`, which needs approval) and email; the order page shows it too.
- **Owner settings.** In Settings the owner sets the percentage (0 switches it off) and the cut-off hour.
- **What the shop shows.** Product pages and checkout show a short promise list: the arrival day, the credit if it's late (connected mode only, where the server issues it), the returns terms and cash on delivery, if offered.

Migration **034** (the AI listing helper) is applied to the hosted project, and `ai-assist` is deployed. It runs once `ANTHROPIC_API_KEY` is set. It adds:
- **The AI listing helper.** On the seller's listing form, "Draft my listing" sends the seller's notes and up to three of their photos to the `ai-assist` function. That function asks Claude Opus 5.5 for a draft, and the form fills the empty fields; the seller can choose to replace what they've written. The draft also lists questions for the seller to check before saving. Listings are still moderated as before.
- **Who can use it.** Only store members and staff, and only once the shop is connected and they are signed in.
- **Limits.** In Settings the owner can switch it off, see 30-day usage and set daily limits per person (default 20) and for the shop (default 300). Each request is logged with its token counts, but not the notes or photos. The usage API also permits Finance staff.
- **Privacy.** The privacy policy names Anthropic and says what is sent.

To switch it on:
1. Create an API key at console.anthropic.com, and set a monthly spend limit there.
2. In your own terminal, run `npx.cmd supabase secrets set ANTHROPIC_API_KEY=<the key>`. Don't paste the key in chat or commit it. The deployed function picks it up; no redeploy is needed.

Migration **033** is applied to the hosted project, and `daily-jobs` and `send-notifications` are redeployed with it. It adds **cart reminders**, which are opt-in:
- **Off until the buyer switches them on.** A signed-in buyer turns them on in My Account and chooses WhatsApp or email.
- **The cart is kept only while they're on.** The site then saves a copy of the cart (products and quantities) after each change. Switching reminders off deletes it.
- **One reminder per cart.** `daily-jobs` queues it when a cart has sat unchanged for a day. There's no reminder after an order, for a cart over a week old, or when nothing in it can be bought, and never more than once a week.
- **Before sending.** The updated `send-notifications` checks that the queued reminder still applies to the buyer's cart and contact preference. Redeploy `send-notifications` to activate this check.
- **Templates.** The email goes out once the email secrets are set. WhatsApp needs a `cart_reminder` template approved first (see `supabase/functions/README.md`). Until then, WhatsApp reminders wait in the queue like other messages.

- **Second sign-in step.** Staff sign in with the email code, then an authenticator app code
  (Supabase's TOTP, `aal2`). Until then the database treats them as an ordinary account: no
  staff reads and no staff actions (`shop_settings.staff_mfa_required`, on by default). In the
  Supabase dashboard, check **Authentication → Multi-Factor → TOTP** is enabled before staff
  first sign in. A staff member who loses their phone has their factor removed by the owner in
  **Authentication → Users**, then sets it up again.
- **Roles.** `staff_roles`: `owner` (everything), `operations` (orders, delivery fees and prices,
  riders, resending messages), `support` (complaints, returns, support cases, hiding content),
  `catalogue` (listings, sellers, seller applications) and `finance` (closing payment
  requests, recording seller payouts). `app.staff_only()` checks the role for every staff action and logs it; an action
  not yet given a role is owner-only. Existing staff became owners when 029 was applied.
- **First owner.** In the Supabase SQL editor, for an account that has signed in once:
  `UPDATE users SET is_staff = true WHERE email = 'you@…';`
  `INSERT INTO staff_roles (user_id, role) SELECT id, 'owner' FROM users WHERE email = 'you@…';`
  After that, the owner adds and removes staff and changes roles in the admin panel's **Staff**
  section. The shop always keeps at least one owner.
- **Sections.** Dashboard (what needs attention), orders (search, detail, confirm, dispatch,
  delivery fee, cancellations, CSV export), payments to check, support (complaints with
  "assign to me", returns), seller and rider applications (views, search, paging), listings and
  seller verification, delivery prices, payouts (due, held, paid; record a transfer; CSV), the
  message queue (handover codes are never shown to staff), staff and roles (owner), shop
  settings (owner: VAT, commission and payout hold, cash on delivery, lay-by, support reply
  hours, the second-step requirement, the site address) and the audit log (the owner sees
  everyone's actions, others their own; CSV). Every change is role-checked and logged with
  the values before and after.
- **CSV files** open in Excel or Google Sheets. A cell that starts with `=`, `+`, `-` or `@` is
  saved as text, so a spreadsheet never runs it as a formula.

## Staging rehearsal

Accounts: **Buyer A**, **Buyer B**, a **store owner** (approved seller application) and a
**staff** account (`users.is_staff`). Use the staging site with `settings.api` pointing at staging.

| # | Check | Expected |
| --- | --- | --- |
| 1 | Buyer A signs in with the email code; Buyer B signs in on another browser | Each sees only their own My Account, orders and receipts |
| 2 | Buyer B opens Buyer A's order and receipt (`#/order/ZS-…`, `#/receipt/ZS-…`) and calls `order_receipt` / `send_receipt` with A's reference | "No order with that reference on your account"; nothing queued |
| 3 | Buyer A reviews the server total, then staff change that product's price or a delivery rate, then A places the order | Refused: "The price changed…" or "The delivery fee changed…"; A reviews again |
| 4 | Buyer A double-clicks Place order, or retries after cutting the network | One order; the retry returns the same reference |
| 5 | Two buyers order the last unit at once | One order succeeds; the other sees "Only 0 left" |
| 6 | Leave a session open past the token lifetime, then act | The session refreshes, or the buyer is asked to sign in again; no data from another account |
| 7 | The store owner records packed → dispatched (with a tracking number) → delivered with Buyer A's handover code; a wrong code five times on a second order | Delivered once every store hands over; the second order locks and needs photo evidence |
| 8 | The store owner tries another store's orders, and a buyer tries the staff screens | Refused by the database, not just hidden |
| 9 | Staff edit delivery prices, approve a seller and a rider (rider only after "in-person checks") | Each change appears in `staff_actions` with the staff member's name |
| 10 | With WhatsApp and email secrets set and the sender scheduled, place an order with a receipt email | `notifications` rows go from queued to sent; failures show `last_error` |
| 11 | Payment provider sandbox: a prompt, a duplicate webhook, a failed and a refunded payment | One payment recorded per provider reference; refunds reconcile |

Record the date, who ran it and the result of each line. Only then supply the production
publishable key and set `settings.api.enabled: true` on the live site.

The configured standard rate is consistent with ZRA's published VAT material;
that does not verify **this business's** registration or which supplies are taxable.
Check the actual ZRA record/certificate and appropriate tax treatment before
enabling live VAT. [ZRA VAT guide](https://www.zra.org.zm/wp-content/uploads/2021/05/VAT-Guide-2021.pdf)

## Store teams

Migration 020 lets a store's owners build a team (021 pins a helper's search path). Both are applied to the hosted project.

- **Roles.** Owner (everything, including the team and payouts), Manager (store details, listings,
  prices, offers, promotions, deals, orders, shipments and complaints), Listings (products, prices,
  stock, photos, offers and buyer questions), Dispatch (orders, packing, shipments and delivery
  proof) and Finance (orders, sales and payouts, view only). Every store rule in the database now
  checks the role, not just membership. Existing members keep owner rights; the unused `staff`
  role becomes `manager`.
- **Invitations.** An owner invites an email address with a role from Seller Centre → Store team
  (`#/team`). The invitation shows on My Account only for the account that has **confirmed** that
  email, and expires after 7 days. No email is sent yet: the owner tells the person to sign in.
  Connect an invitation message to the notification sender before relying on that.
- **Safeguards.** Only owners invite, change roles or remove people; anyone can leave. A store
  always keeps at least one owner. Up to 20 people per store, counting open invitations, and 30
  invitations a day. Every change is kept in `seller_team_events`, shown to owners as "Recent
  changes". Zed Supply staff can manage any store's team; their changes are also in `staff_actions`.
- **First owner.** Staff still add a new store's first owner, as before (a `seller_members` row,
  which defaults to owner), or invite them with `seller_invite` while signed in as staff.

`db/tests/team.sql` covers invitations, each role's access, the last-owner rule, expiry, the size
limit and the logs. The demo Seller Centre has a browser-only preview of the same screen.

## Seller applications

Migration 022 replaces the WhatsApp hand-off for seller applications once connected mode is on.
Until then the live site still sends applications to WhatsApp.

- **Applying.** Sell on Zed Supply (`#/sell`) asks the applicant to sign in with their email, then
  stores the application: business, contact, phone (converted to +260…), town, optional PACRA
  number, departments and a description. One open application per account, at most 3 a month.
  The applicant follows it under My Account and can withdraw it while it is open, including
  while updating it after a request for more information.
- **Staff queue.** My Account → Seller applications (`#/staff-applications`) has To review (new
  and under review, oldest first), Awaiting applicant (more information requested), Approved, Not
  approved and Withdrawn views, 25 per page with Next and Previous pages. Search matches business,
  contact person, email, phone (typed as 0977… or +260977…), town and PACRA number. Staff can mark one
  under review, ask for more information or reject (both need a message the applicant sees), or
  approve. Asking for more information lets the applicant update and resubmit the same application.
- **Approval** opens the store in one step: a `sellers` row (verified, using the store ID and name
  staff confirm), with the applicant as its owner. **VAT is off** on new stores; set
  `vat_registered` and the TPIN only after checking them with ZRA. Check the PACRA number on the
  PACRA register before approving; the site does not check it.
- **Records and messages.** Every staff decision is in `staff_actions`. Each decision also queues
  the WhatsApp template `seller_application_update` (see `supabase/functions/README.md`): create it
  in WhatsApp Manager and redeploy `send-notifications`, or those messages are skipped. The
  outcome always shows on My Account.

`db/tests/applications.sql` covers applying, privacy between applicants, the staff decisions,
resubmission, approval opening the store with its owner, withdrawal and the limit.

## Trade buying

Migration 023 adds the first phase of buying for farms, building sites, shops and companies. It
works in demo mode now and on the server once connected mode is on. Migration 023 is not yet
applied to the hosted project.

- **Selling units.** A listing can be sold by the bag, tonne, sheet, m³ and other units
  (`sell_unit`; the list matches `SELL_UNITS` in `js/products.js`). Prices, cart lines and
  WhatsApp messages then say "K185 per bag" and "150 bags".
- **Trade quantities.** A listing marked `trade` takes up to 9,999 per order line instead of 99,
  with an optional minimum order (`min_order_qty`) and multiples (`order_step`). Bulk prices reach
  9,999 for trade listings and start above the minimum. `place_order` enforces all of this, so a
  changed browser can't get round it. Carts kept with the account hold up to 9,999.
- **Heavy items.** `heavy_delivery` marks items that go by truck or are collected. Checkout lists
  them with their total weight when sellers give `unit_weight_kg`, and the order is flagged
  `heavy_delivery` so the seller and staff know the delivery fee needs a quote. Payment already
  waits for the delivery fee, so no extra rule is needed.
- **Business details.** Buyers save a business name, optional TPIN (10 digits) and billing
  address in My Account (`set_business_details`), or enter them at checkout. They are copied onto
  the order (`orders.business_*`) and shown on the order and its printable summary, labelled as an
  order summary, not a tax invoice. The `place-order` function passes these three fields through;
  redeploy it with the other edge functions.
- **Sellers** set all of this under "Trade and bulk buying" when adding a product, or with the
  optional `unit, minQty, multiples, heavy, weightKg` columns in the spreadsheet upload.

`db/tests/trade.sql` covers the listing rules, bulk prices, ordering limits, the business details
and the truck flag. Later phases (quote requests, company accounts with approvals, seasonal
pre-orders) are not built.

## Delivery handover codes

Migration 024 gives every order a private 6-digit handover code (`order_handover_codes`), issued
by a trigger when the order is placed. Migration 024 is applied to the hosted project.

- **Only the buyer can read it**, on their order page. Sellers, riders and staff can't, so nobody
  else can confirm a delivery for the buyer. A share link lets the buyer pass it to whoever is
  receiving a gift.
- **The rider or seller enters it** in Store fulfilment once the parcel is in the buyer's hands
  (`record_handover`). It records the delivery, or the collection for collection and pickup orders,
  without photo evidence, marks the event `handover`, and once every store on the order has
  handed over, marks the order delivered, which starts the payout hold.
- **Wrong codes are counted.** After five the code locks and the delivery needs private photo
  evidence through `record_shipment`, which stays available when the buyer can't be there.
- Orders still on their way when 024 is applied get a code too. Codes aren't sent by WhatsApp or
  SMS yet: buyers without an account (guest orders) can't see theirs, so their deliveries use
  photo evidence until a notification template is added.

`db/tests/handover.sql` covers issuing, who can read the codes, the handover itself across two
stores, wrong codes and the lock.

## Delivery fees, receipts and courier tracking

Migration 025 prices delivery on the server and adds receipts and courier tracking. It is not yet
applied to the hosted project.

- **Rate card.** `delivery_rates` holds one row per zone (same town, same province, elsewhere in
  Zambia) and speed (standard, express, same day, truck), with the kilograms the fee includes and
  the price of each further kilogram, and optionally a courier's own price. Each seller's parcel is
  priced on its own. `app.delivery_quote()` and `js/delivery.js` apply the same rule, and
  `tests/delivery.test.cjs` and `db/tests/checkout_delivery.sql` check the same figures, so the
  fee in the cart is the fee charged. The table starts **empty**: until real rates are added,
  delivery stays "quoted before you pay" exactly as before. Add the same rates to
  `settings.delivery.rates` in `js/catalogue.js` so the storefront shows them.
- **Free delivery and same day.** `shop_settings.free_delivery_min_zmw` (empty = off) and
  `free_delivery_zones`; same day needs `same_day_towns`, the seller's `seller_locations.same_day`
  and an order before `same_day_cutoff` (Zambian time) on an open day.
- **Checkout.** `place_order` now stores `delivery_zmw`, `delivery_speed` and one `order_parcels`
  row per seller, and refuses the order if the delivery fee differs from `expected_delivery_zmw`
  (the fee the buyer reviewed). With a fee in place, the buyer can pay at once: staff no longer
  need to confirm it by hand. Parcels with no rate still wait for staff, as before.
- **Couriers' live prices.** The `courier-quote` function prices from the rate card and, for one
  connected courier, asks the courier's API instead (`COURIER_API_URL`, `COURIER_API_KEY`,
  `COURIER_API_COURIER`, `COURIER_CONTRACT_VALIDATED=true` after its sandbox passes). A live price
  is saved for 30 minutes (`delivery_quotes`) and charged only for the same cart and destination.
  No courier is connected yet: none of the couriers listed publishes an API we've verified.
- **Tracking.** A seller's tracking number at dispatch reaches the parcel. A connected courier
  posts events to `courier-webhook` (signed with `COURIER_WEBHOOK_SECRET`), recorded once each
  (`courier_tracking_events`) and shown to the buyer; "out for delivery", "delivered" and "failed"
  also queue a `parcel_update` message. A courier's "delivered" doesn't complete the order: the
  handover code or photo evidence still does, so payouts aren't released on a courier's word.
- **Receipts.** `order_receipt()` (buyer or staff only) feeds the receipt page, which prints or
  saves as PDF on its own. `send_receipt()` queues it to a Zambian WhatsApp number or an email
  address, five times a day per order. A `receipt_email` given at checkout is sent automatically.
  Email goes through `send-notifications` once `EMAIL_API_KEY` and `EMAIL_FROM` are set (Resend's
  API by default; `EMAIL_API_URL` for another provider with the same format). WhatsApp needs the
  `order_receipt` and `parcel_update` templates approved first.

## Delivery prices in one place, guest handover codes and rider sign-up

Migration 028 is applied to the hosted project.

- **One source for delivery prices.** The database's rate card and delivery settings are the only
  place prices live. The storefront loads them at start (`delivery_settings()`), so the cart shows
  exactly what checkout charges; `js/catalogue.js` no longer holds prices. Without a connection
  the fee is confirmed on WhatsApp, as before. Demo mode uses the sample card.
- **Staff edit them on the site.** My Account → Delivery prices (`#/staff-delivery`, staff only):
  rates per courier, zone and speed, free delivery, same-day towns and cut-off, closed days, the
  default parcel weight and the sending town for items without a seller location. Changes go
  through `staff_save_delivery_rate`, `staff_delete_delivery_rate` and
  `staff_set_delivery_settings`, which check them and log each one in `staff_actions`; direct
  writes to `delivery_rates` are no longer allowed.
- **Couriers' live prices in the cart.** Choosing a courier asks `courier-quote`; when that
  courier is connected, its price replaces the rate card, is held for 30 minutes and is charged
  at checkout (`delivery_quote_id`).
- **Handover codes for guests.** The code goes on WhatsApp to the order's phone when it's
  dispatched (template `handover_code`), and `place-order` returns it to a guest straight after
  ordering. The storefront's connected checkout still asks buyers to sign in, so guest orders come
  from WhatsApp orders that staff record or from other channels using `place-order`.
- **Receipts as PDF files.** "Download PDF" builds an A4 PDF in the browser (`js/receipt-pdf.js`),
  with the same design and logo; Print stays available.
- **Rider sign-up**, behind `settings.riders.open` (off). Riders apply from a verified account;
  staff (`#/staff-riders`) review, ask for more, invite them to in-person checks and only then
  approve: the database refuses an approval that skips the checks. No ID or licence numbers are
  collected online. The checks listed are proposals: confirm them before opening sign-up.
  Template `rider_application_update` tells riders each decision.

## Native catalogue pages

Run `npm run build:storefront` after approved catalogue changes. It currently
generates 26 department pages plus the department index, and zero product pages
because the live catalogue is empty. It never indexes sample listings.

For server-managed listings, export an approved public snapshot and set
`STOREFRONT_SNAPSHOT` to its local JSON path when building. Product objects may
use the current catalogue field names or the supported database names. Supply
`SITE_URL` for a different HTTPS production origin. Rebuild on publication/removal
and price/content changes. The generator removes only previously generated HTML
listed in its manifest and bearing its ownership marker, preserving unrelated files.

The frontend uses indexed `catalogue_page()` reads rather than downloading the
entire catalogue for search. Cursor pagination has a bounded page size and active
listing visibility. Dedicated server filters for every rich product attribute and
advanced relevance tuning are not yet implemented.

## Validation boundaries and next work

Local verification completed with 56 Node regression tests, 30 light/dark Chrome
browser cases, all 19 migrations, all eight SQL suites, concurrency tests and
repeatable reference seeds. Branding coverage includes 113 exports and their
hashes; department alpha and image budgets remain checked. Hosted services and
provider contracts were not exercised. The launch check fails intentionally
while required facts and approvals remain absent.

Node and browser contract tests cover disabled activation, verified contact checks,
expired sessions, variant/add-on identifiers, quote review/invalidation, trusted
checkout identity and pricing, branding exports and static-page safety. New SQL
tests exercise ownership, rollback, shipment evidence, support escalation,
payment attempts and refund limits on PostgreSQL. Browser service responses are
mocked; they do not prove the hosted Auth/provider configuration works.

Before production, complete actual provider/courier acceptance, robust payment
and settlement monitoring, guest access tokens if guest online payment is added,
unpaid reservation-expiry policy, recovery after a tab is closed during submission,
support conversations and reverse logistics, server-backed review/address/alert
management, upload scanning/retention, staff MFA and deployment headers/rate limits.
These are explicit remaining tasks, not hidden behind working interface previews.
