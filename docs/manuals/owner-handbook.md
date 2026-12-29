<img src="../../assets/brand/logo-print.png" alt="Zed Supply Royal Signature, Everything Within Reach" width="260">

# Zed Supply owner handbook

For the owner of Zed Supply. It explains how the shop is put together, what the owner decides and does, and what is still to do before launch. Last updated 29 December 2026.

Use the full Zed Supply logo (the silver crowned ZS monogram with the ZED SUPPLY lettering) and "Everything Within Reach" on navy for the shop and documents. Use the crowned ZS monogram alone for app icons and sample artwork, and the crown alone for the small browser tab icon. The shop buttons at the top (menu, search, location, account, wishlist and cart) are silver icons with angled edges. Keep the gold star for saved items and the green counters for quantities. Keep the original artwork private so you can replace the watermark without stamping an image twice.

> This handbook lives in a public repository. Never write passwords, keys, recovery codes, bank details or private business documents in it. Those stay in your password manager and your private business folder.

## 1. The pieces

| Piece | What it is | Where |
| --- | --- | --- |
| Live shop | The public website. Orders go through WhatsApp | `https://nindejr.github.io/zedsupply/` (GitHub Pages) |
| Staging shop | A full copy connected to the staging database, for trying changes and accepting them before launch | `https://zedsupply-staging.pages.dev/` (Cloudflare Pages) |
| Admin panel | Where staff run orders, sellers, payments and settings | `/admin/` on either site; only staging is connected today |
| Production database | Supabase project `zedsupply` | Supabase dashboard |
| Staging database | Supabase project `zedsupply-staging` | Supabase dashboard |
| Code | Everything above, with its history and automatic checks | GitHub repository `Nindejr/zedsupply` (public) |

Every change goes to GitHub, where automatic checks run (storefront, database and build tests). The live site and staging update from GitHub after the checks pass. Database changes ("migrations") are applied to both databases separately.

**Made-up figures on staging.** So you can see what the admin analytics look like with a busy shop, staging can be filled with six months of made-up activity for its four sample stores: buyers, orders, payments, refunds, deliveries, reviews and complaints. They're clearly marked (orders start `ZS-FK`, complaints `ZC-FK`), no messages go out, and one step removes them all again. It never runs on the live database. Ask your developer to load or remove it ("load the sample activity on staging" or "remove the sample activity"). The practice admin on a computer shows the same kind of figures.

## 2. Your accounts and how to keep them safe

- **GitHub, Supabase and Cloudflare**: use a strong unique password and two-step sign-in on each. Keep recovery codes offline.
- **Admin panel**: you sign in with your email and an authenticator app (see the [staff admin manual](staff-admin-manual.md#1-signing-in)). You are the **Owner** on staging.
- **Secrets** (the database password, the service key, the Anthropic API key, the cron secret) are set only in the Supabase dashboard, never pasted in chat, email or files.
- If you think a secret has leaked, change it in its dashboard first, then tell your developer.

## 3. Running the team

- Add staff in **Admin → Staff** (they sign in to the shop once first). Give each person only the roles their job needs: operations, support, catalogue or finance.
- Decide in **Admin → Analytics → Dashboard settings** which roles see each analytics area.
- Review the **Audit log** weekly: every staff action is there with a name.
- New staff: use the [training manual](training-manual.md).
- Someone leaves: **Remove from staff** the same day.

## 4. Settings you own

All in **Admin → Settings**; each change is logged. See the [staff admin manual](staff-admin-manual.md#15-settings-owner) for the full list.

| Decide | Notes |
| --- | --- |
| VAT status | Tick "registered" only if Zed Supply is registered with ZRA, and "checked" only after checking the TPIN on ZRA's record |
| Commission and payout hold | Must match the seller agreement |
| Cash on delivery limit, lay-by terms | Balance buyer convenience against refused parcels |
| Complaint reply time | The help centre promises 2 working days |
| Late-parcel credit | Who funds it must be in the seller agreement |
| AI listing helper | On or off, and daily caps (these cap the cost) |
| Staff authenticator | Keep on |

## 5. Before launch: still to do

The command `npm run check:launch` lists what blocks switching the live shop to database ordering. As of 27 December 2026:

**Business details and policies (owner)**

- Confirm the registered business name, street address and support hours (placeholders such as `[REG NUMBER]` show on the site until then).
- Approve delivery coverage, prices and promised times.
- Approve the returns and refund policy (currently interim) with legal advice.
- Approve the terms of use and seller agreement, including the **commission**, the **payout hold** and **who funds late-delivery credits**; then fill in the seller fees placeholder.
- Have the privacy policy checked by a Zambian legal adviser under the Data Protection Act 2021, including the new product view counting (anonymous daily totals for every visitor).
- Confirm VAT status with ZRA.

**Set-up still owed (owner, in dashboards)**

- **Cron secret and scheduled jobs on staging**: a long random secret you generate and set in Supabase, then two schedules: one every few minutes that sends queued WhatsApp messages, and one daily that releases seller payouts whose hold has passed, cancels unpaid lay-bys, queues cart reminders and credits late parcels. Step-by-step instructions are in `supabase/functions/README.md`.
- **Own email sender (SMTP)**, for example a transactional email service. Until it's set up, the built-in sender's tight hourly limit means buyers and sellers can't sign in reliably, so seller tools and buyer accounts stay off.
- **Payment provider**: a licensed mobile money and card provider account, sandbox testing and reconciliation. Payment prompts stay off until then.
- **Real catalogue**: real products, photos and sellers; then switch the sample catalogue off.

**Security decisions (from the 27 December 2026 review)**

- **Guest-order abuse**: add a bot check on guest checkout (for example Cloudflare Turnstile), cancel unpaid guest orders after a time you choose so their stock returns, and limit orders per network address. You need to choose the cancel window.
- **Frame protection on the live site**: GitHub Pages can't send the header that stops other sites framing the shop. Moving the live site to a host that can (such as Cloudflare Pages, as staging already uses) fixes it.

## 6. Routine checks

| How often | Check |
| --- | --- |
| Daily | Dashboard tiles: orders to confirm, fees to quote, payments to check, complaints, failed messages |
| Weekly | Audit log; payouts due; applications waiting; listings reported by buyers |
| Monthly | Analytics against targets; vouchers in use; staff list and roles; AI helper usage and cost |
| After each release | The live site and staging open, a product page opens, the admin signs in on staging |

## 7. Working with your developer or AI assistant

Short instructions that are understood in this project:

| You say | What happens |
| --- | --- |
| "commit and push" | Changes are saved to GitHub (main), merged into staging, and the automatic checks are watched |
| "push it" | Database changes (migrations) are applied to production and staging |
| "kindly review the changes made by the other agent" | Uncommitted changes are reviewed, fixed and tested, then you're asked before anything is committed |

Every change should come with its tests, and with updated manuals (this one, the staff admin manual, the training manual and the buyer and seller guides) where it affects them.

## 8. Where to find more

- `PRODUCTION-READINESS.md`: what's done and what's left, including the security and data-protection reviews.
- `ANALYTICS.md`: every figure in the admin analytics and store insights.
- `INTEGRATION-READINESS.md`: sign-in, payments, messages and other services.
- [Staff admin manual](staff-admin-manual.md), [training manual](training-manual.md), [buyer guide](../guides/buyer-guide.md), [seller manual](../guides/seller-manual.md).
