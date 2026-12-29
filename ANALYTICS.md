# Admin analytics

The statistics and analytics dashboard is at **Admin → Analytics** (`/admin/#/analytics`).
Every figure is worked out on the server from the shop's own records by `public.staff_analytics`
(migrations `20261225000045_analytics.sql`, `20261225000046_analytics_refund_filters.sql` and
`20261225000047_analytics_payment_filters.sql`). The page (`js/admin-analytics.js`) draws the figures with
`js/admin-charts.js`, which uses plain SVG and no third-party code, so the admin page's strict
Content-Security-Policy still holds.

Nothing on the dashboard is invented. If the database has no source for a figure, such as visits,
devices, costs or server load, the dashboard says so and names the source to connect (see
[Outstanding integrations](#outstanding-integrations)). Forecasts, targets and converted currencies
are labelled on the page.

## Local preview (no database or account)

To see the admin panel and the dashboard on your own computer before anything goes to staging:

```
npm run preview:admin
```

- This opens `http://127.0.0.1:4174/admin/index.html?preview=1#/analytics` in your browser.
- Sign-in is skipped and every section shows sample data. The analytics figures are the server's
  real output for the fictional activity in `db/staging-activity.sql` (180 days of orders,
  payments, refunds, payouts, deliveries, reviews and complaints), for the last 7, 30 and 90 days.
  Other periods show the nearest of those, and the dates are moved up to today.
- After changing the analytics or the sample activity, rebuild the figures with
  `npm run preview:data` (needs PostgreSQL on this computer; see `db/README.md`). The same activity
  can be loaded on staging to see the real admin with figures.
- A gold banner says it's a preview. Nothing is saved or sent anywhere: saving shows "Preview:
  nothing is saved", and the page makes no outside requests.
- To see another role's view, run `npm run preview:admin -- finance` (or operations, support,
  catalogue).
- "Leave preview" on the banner turns it off. Press Ctrl+C in the terminal to stop.
- The preview (`js/admin-preview.js`) only switches on at `localhost` or `127.0.0.1` with
  `?preview=1`, so it never runs on the published sites. The sample figures are only served by
  the local server.

## Access

- Staff sign in as for the rest of the admin, with an email code (or the emailed sign-in link, opened in the same browser within an hour) and an authenticator app (aal2).
  The server refuses analytics to anyone else.
- The dashboard has 13 areas: executive overview, sales and revenue, financial, products and
  inventory, orders and deliveries, users and customers, customer care, marketing and conversions,
  geography, website traffic, system performance, security and audit, and data quality.
- The **owner** sees every area. In *Dashboard settings → Who sees each area*, the owner decides which
  roles (operations, support, catalogue, finance) see the other areas. The server checks these rules
  on every request, and each change is written to the audit log as `set_analytics_access`.
- Starting access:

| Area | Roles besides the owner |
| --- | --- |
| Executive overview, Sales, Customers, Geography | operations, finance |
| Financial | finance |
| Products and inventory | operations, catalogue, finance |
| Orders and deliveries, System performance | operations |
| Customer care | operations, support |
| Marketing | catalogue, finance |
| Website traffic | operations, catalogue, finance |
| Security and audit | owner only |
| Data quality | operations, catalogue |

- Finance and the owner set **monthly targets** for sales, orders and new buyers. These are logged as
  `set_analytics_target`. A target is shared out across the days of its month, so a 10-day period
  in a 31-day month is measured against 10/31 of that month's target.
- Each staff member can keep up to 20 **saved views** (filters and key-figure layout). Nobody else
  can see them.
- Top buyers are shown as "Account N" or "Guest" plus the last four digits of the phone number. To
  see who a buyer is, open them in Orders, where access is already limited by role.

## Filters and periods

- One filter bar applies to every chart. Province, department, payment and fulfilment narrow the
  order figures. The Financial tab includes payments, attempts and refunds recorded in the period for
  matching orders, even if the buyer ordered earlier. Payment filters use the order's payment
  method. New accounts, commission and payouts stay shop-wide, and the page says so when those
  filters are on. The filters are:
  - period: real time, today, yesterday, the last 7, 30 or 90 days, this or last week, month,
    quarter or year, year to date, all time (the last five years), or custom dates;
  - comparison with the period before;
  - province, department, payment method, fulfilment, and time zone (Africa/Lusaka by default).
- Filters are kept in the page address, so a view can be bookmarked or shared with a colleague who
  has the same access. You can also click a department, province or payment method on a chart to
  filter by it.
- **Comparison** uses the same number of days immediately before the chosen period.
- **Grouping:** each day for periods up to 92 days, each week up to two years, each month beyond that.
- **Real time** shows today's figures and refreshes every minute. Auto-refresh can also be set to every
  1, 5 or 15 minutes in *Dashboard settings*.
- **Currency:** records are in Zambian Kwacha (ZMW). *Dashboard settings* can show amounts in USD, ZAR,
  GBP, EUR or CNY at a rate you enter on that device. Converted amounts are labelled, and exported
  files stay in kwacha.

## Key figures (definitions)

"Orders in the period" are orders placed between the start of the first day and the end of the last
day, in the chosen time zone. A buyer is an account, or a guest identified by phone number.

| Figure | Definition | Formula |
| --- | --- | --- |
| Sales | Charged for orders that weren't cancelled: item prices after vouchers, plus delivery fees and any VAT added | Σ (order total + delivery fee) |
| Net sales | Sales less refunds paid in the period (with filters on, refunds on matching orders only) | Sales − refunds |
| Orders | Orders not cancelled | count |
| Average order value | Typical spend per order | Sales ÷ orders |
| Items sold | Units on orders not cancelled | Σ quantity |
| Buyers | Different people who ordered | count(distinct buyer) |
| New buyers | Buyers whose first ever order is in the period | |
| Returning buyers | Buyers who had ordered before the period | Buyers − new buyers |
| Cancellation rate | Share of orders placed that were cancelled | cancelled ÷ placed × 100 |
| Collected | Payments recorded on orders placed in the period (the Financial tab counts payments by the day they were received) | Σ paid |
| Refunds | Refunds paid out in the period | Σ refund events |
| Commission earned | Commission on seller payouts created in the period | Σ payout commission |
| New accounts | Buyer accounts created (staff excluded) | count |
| On-time delivery | Parcels with a promised day that arrived by it | (promised − late) ÷ promised × 100 |
| Repeat rate | Share of everyone who has ordered, up to the end of the period, with two or more orders | |
| Lifetime value | Average total spend per buyer, for everyone who has ordered up to the end of the period | |
| Active buyers (day / 7 days / 30 days) | Buyers who placed an order on the period's last day, or in the 7 or 30 days up to it. Sign-ins are in Auth logs | |
| Hours to dispatch / deliver | From order placed to the parcel's dispatched / delivered event | median, quartiles, 90th percentile |
| First reply / resolve time | From complaint opened to first staff reply / resolution | |
| Stock value at listed prices | Units in stock × listed price. Cost prices aren't recorded | |

**Statistics.** Spreads are shown as box plots with the count, mean, median, mode, lowest, highest,
quartiles, 90th percentile, standard deviation and outlier fence (1.5 × the interquartile range).
Moving averages are trailing.

**Forecasts** are least-squares straight lines through the period's values. They come with a 95%
range (±1.96 × the residual standard error) and the fit (r²).

**Unusual days** are those at least 2.5 standard deviations from the period's mean; at least
7 points are needed.

**Correlation** is Pearson's r, and it is labelled as not proving cause.

**Insights** report:
- figures that moved by 15% or more (counts need at least 5);
- unusual days;
- progress against targets;
- stock running out, orders waiting to be confirmed, and payments to check;
- cancellations above 10%.

## Exports and reports

- **CSV**: opens in Excel; text that looks like a formula is neutralised.
- **Excel**: a workbook (`.xlsx`, made in the browser by `js/admin-workbook.js`) with the Zed Supply logo, the area, dates, time zone and filters at the top, and numbers stored as numbers.
- **JSON**: the full figures, plus the period, filters and time zone.
- **Print / PDF**: through the browser's print window; controls are hidden when printing.
- **Single charts**: each one downloads as **SVG** or **PNG**, and its figures as CSV. Charts can also
  be expanded to full screen.
- *Reports and exports* puts several areas into one printable document.
- **Scheduled email reports** need the email service and a scheduled job (see below).

## Accessibility and layout

- Each chart has a text summary for screen readers and a "Show the figures" table.
- Tooltips appear on hover and on keyboard focus.
- Legends are buttons that hide or show a series.
- Colours meet 3:1 against the card, and labels on coloured tiles meet 4.5:1, in both light and dark
  mode.
- The dashboard follows the device's light or dark setting, as the rest of the site does, and works on
  phones without sideways scrolling.
- Key-figure cards can be dragged into order, or ordered and hidden in *Dashboard settings*. The
  layout is kept on that device and can be restored to the standard one.
- `tests/browser/analytics.spec.cjs` runs axe accessibility checks.

## Configuration

| Setting | Where |
| --- | --- |
| Who sees each area | Dashboard settings (owner); table `analytics_access` |
| Monthly targets | Dashboard settings (finance, owner); table `analytics_targets` |
| Saved views | "Save this view"; table `analytics_views` (per person) |
| Key figures shown, display currency, auto-refresh | Dashboard settings, stored on the device |
| Default time zone | Africa/Lusaka; change per view with the Time zone filter |

## Outstanding integrations

These parts of the specification need data the shop doesn't hold yet. The dashboard shows a "Needs a
data source" note in their place.

| Figures | Source to connect |
| --- | --- |
| Visitors, sessions, page views, bounce and engagement, landing and exit pages, traffic sources, search, devices, browsers, visitor locations, Core Web Vitals, real-time visitors, product views | GA4 Data API, through a server function with a service account kept as a Supabase secret |
| Heatmaps and session recordings | Microsoft Clarity (already on the shop for visitors who accept cookies) |
| Server load, database, storage, bandwidth, API response times, HTTP errors | Supabase Management API (access token as a secret) |
| Uptime, downtime, incidents | An external uptime monitor and its API |
| Sign-in attempts, lockouts | Supabase Auth audit log. Shown automatically when the database can read it; otherwise Authentication → Logs |
| Costs, expenses, gross and net profit, margins, cash flow | An expenses ledger or the accounting system's export |
| Ad spend, ROAS, cost per click, acquisition cost | Google Ads, Meta and LinkedIn reporting APIs, or monthly figures entered by finance |
| Scheduled emailed reports | `EMAIL_API_KEY` (see INTEGRATION-READINESS.md) and a scheduled job |
| Questions in plain language | Possible later through the existing AI helper, answering only from these figures |
| District-level geography | Orders record town and province, not district |

## Tests

- `db/tests/analytics.sql` covers access by role, the owner's access changes, every area over 1, 30,
  400 and 1830 days, figures checked against known orders, filters, input checks, targets and saved
  views.
- `tests/analytics.test.cjs` covers the statistics, formatting, chart output, empty states, escaping,
  period ranges and insights.
- `tests/browser/analytics.spec.cjs` uses `tests/browser/analytics-fixture.json`, which is the real
  server output for the database test's records. It covers every area, filters, drill-down,
  tooltips, legends, exports, saved views, targets, access settings, role limits and accessibility.

## Store insights for sellers (Seller Centre)

Sellers see their own store's figures at **Seller Centre → Store insights** (`#/insights`, or
`#/insights/<store id>` for someone on more than one store). The figures come from
`public.seller_insights(sid, p_from, p_to)` (migration `20261227000049_seller_insights.sql`), using
only records the shop already holds: orders, returns, reviews, stock and payouts. Nothing new is
tracked about buyers or visitors. `js/seller-insights.js` draws the page with the same
`js/admin-charts.js`; both load only when a seller opens it.

**Access.** Store roles that include sales (owner, manager, finance) see the figures; payouts also
need the payouts permission (owner, finance). Listings and dispatch roles, buyers, other stores and
visitors are refused. Zed Supply staff can open any store's insights. One store never sees another
store's items, even on an order that includes both.

**Period.** The last 7, 30 or 90 days or 12 months, or chosen dates (up to two years, none in the
future), in Zambian time. Points are by day up to 62 days, then by week, then by month. Each figure is
compared with the same number of days just before.

| Figure | Definition |
|---|---|
| Sales | Price of the store's items on orders placed in the period, except cancelled orders. Shop-wide vouchers and delivery are not included |
| Not yet paid | The part of sales on orders not fully paid (unpaid, or a lay-by still part-paid) |
| Refunds | Refunds on returns of the store's items, by the date the refund was made |
| Net sales | Sales − not yet paid − refunds |
| Orders / items sold / buyers | Orders with at least one of the store's items (not cancelled), the items on them, and the different buyers |
| Average order | Sales ÷ orders |
| Cancelled orders | Cancelled ÷ all orders placed in the period; the change is in percentage points |
| Items returned | Items with a return request that wasn't declined ÷ items sold; the change is in percentage points |
| Best sellers | Up to 10 items by sales in the period |
| In stock, not selling | Up to 10 live listings with stock, listed before the period, and no sales in it |
| Running low | Live listings with 3 or fewer left |
| Store performance | `seller_performance`: always the last 90 days |
| Payouts | Held and due now; paid and commission in the period |

Staff analytics count every non-cancelled order as sales; store insights also take out what isn't
paid yet, so a seller sees money actually received.

### Views and baskets (stage 2)

Migration `20261227000050_product_traffic.sql` counts product page views and add-to-basket for every
visitor (the owner chose not to tie this to the cookie banner; the privacy policy says so). Only
daily totals per product are kept (`product_daily_stats`). The shop sends one count per product and kind per
Lusaka day while a tab stays open, and tries again on the next view if a count fails (`countEvent` in `js/main.js`, only when the secure server is on, never in the sample shop
or for obvious bots). `public.count_product_event` then counts each IP address once per product per day (people sharing a connection count as one)
using a SHA-256 hash of the day's secret, the visitor's IP address (first address in
`x-forwarded-for`), the product and the kind. Only the hash is stored; secrets and hashes older than
yesterday are deleted, after which nobody can match a hash to an address. Unknown or hidden
listings, the store's own team and staff are not counted. Visitors can't read or change the tables.

`public.seller_traffic(sid, p_from, p_to)` (same access as store insights) returns views, baskets,
orders, the view-to-basket and view-to-order rates (changes in percentage points), a series, each
item's funnel (top 20 by views) and `counting_since`. The page shows them in **Views and baskets**;
if they can't load, the rest of the page still shows. Search appearances are not counted (owner's
choice). Counts start from the day the migration is applied, so earlier days show none.

Tests: `db/tests/seller_insights.sql` (figures, periods, roles, other stores), `db/tests/product_traffic.sql`
(counting once, exclusions, no addresses kept, deleting old hashes, access) and the store insights and
counting tests in `tests/browser/connected.spec.cjs`.
