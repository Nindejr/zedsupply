<img src="../../assets/brand/logo-print.png" alt="Zed Supply Royal Signature, Everything Within Reach" width="260">

# Zed Supply staff admin manual

For Zed Supply staff who use the admin panel. Last updated 29 December 2026.

> Keep this manual in step with the admin: whoever changes a screen, a role or a rule updates the matching section here in the same change. It contains no passwords, keys or private business details, and must never do so: the repository is public.

**Where the admin is**

- Staging (for practice and acceptance): `https://zedsupply-staging.pages.dev/admin/`
- Live: `https://nindejr.github.io/zedsupply/admin/`. It shows "connect the database" until the live shop takes orders through the database; today the live shop orders through WhatsApp.
- On your own computer, with sample data: see the [training manual](training-manual.md#the-practice-admin).

## Contents

1. [Signing in](#1-signing-in)
2. [Roles: who sees what](#2-roles-who-sees-what)
3. [Dashboard](#3-dashboard)
4. [Orders](#4-orders)
5. [Payments](#5-payments)
6. [Support: complaints and returns](#6-support-complaints-and-returns)
7. [Applications: sellers and riders](#7-applications-sellers-and-riders)
8. [Listings and sellers](#8-listings-and-sellers)
9. [Delivery prices](#9-delivery-prices)
10. [Messages](#10-messages)
11. [Payouts](#11-payouts)
12. [Vouchers](#12-vouchers)
13. [Analytics](#13-analytics)
14. [Staff](#14-staff-owner)
15. [Settings](#15-settings-owner)
16. [Audit log](#16-audit-log)
17. [Store insights for sellers](#17-store-insights-for-sellers)
18. [Security rules for staff](#18-security-rules-for-staff)
19. [Troubleshooting](#19-troubleshooting)

## 1. Signing in

There is no password. Each sign-in has two steps.

1. Enter your **staff email** and choose **Send sign-in email**.
2. Open the email. Click the sign-in link **in the same browser**, within an hour. If the email shows a code instead, type it in **Email code** and choose **Continue**.
3. **First time only:** set up an authenticator app on your phone (Google Authenticator or Microsoft Authenticator). Scan the QR code, or choose to enter a setup key in the app and type the key shown. Then enter the 6-digit code the app shows.
4. **Every time after that:** enter the 6-digit code from the app.

A link only works in the browser that asked for it, for the email that asked, within an hour. A link someone forwards you won't sign you in.

**Lost your phone?** Ask the owner to reset your authenticator (see [Staff](#14-staff-owner)). You set it up again at your next sign-in.

## 2. Roles: who sees what

The owner gives each person one or more roles. The menu shows only the sections your roles allow, and the server checks every action again.

| Role | Can |
| --- | --- |
| Owner | Everything, including staff and settings |
| Operations | Orders, delivery fees and prices, riders, resending messages, sales |
| Support | Complaints, returns and support cases |
| Catalogue | Listings, sellers, seller applications and vouchers |
| Finance | Payment requests, seller payouts and sales |

| Section | Roles |
| --- | --- |
| Dashboard, Audit log | Everyone (the audit log shows your own actions; the owner sees everyone's) |
| Orders | Operations, support, finance (only operations can change an order) |
| Payments, Payouts | Finance |
| Support | Support |
| Applications | Catalogue (sellers), operations (riders) |
| Listings | Catalogue |
| Delivery prices | Operations |
| Messages | Operations, support (only operations can resend) |
| Vouchers | Catalogue changes them; finance sees how they're used |
| Analytics | Depends on the area: see [Analytics](#13-analytics) |
| Staff, Settings | Owner |

## 3. Dashboard

Tiles count what needs attention: orders today, sales today, orders to confirm, delivery fees to quote, orders to dispatch and on the way, payments to check, cancellation requests, open complaints, returns, seller and rider applications, listings to review, failed and waiting messages, and staff actions today. A tile with work waiting is highlighted; click it to go straight to the list.

Operations and finance also see a sales chart for the last 7, 30 or 90 days, with **Download CSV**.

## 4. Orders

**Find an order**: use the status tabs (To confirm, Fee to quote, To dispatch, On the way, Delivered, Cancellation requested, Cancelled) or search by reference, buyer name or phone. **Download CSV** exports the list (up to 1,000 orders).

Open an order to see the summary, items, parcels, delivery updates and payments.

**Daily routine (operations):**

1. **To confirm**: check the items, stock and delivery. Choose **Confirm order**. Confirming opens the buyer's contact details to the seller.
2. **Fee to quote**: where delivery is "to quote" (often heavy or bulky items going by truck), enter **Delivery fee (K)** and a note for the log, then **Set delivery fee**.
3. **Mark dispatched** when it leaves, and **Mark delivered** when it arrives.

> **Mark delivered** asks for confirmation, because a delivery is normally recorded by the buyer's handover code or the rider's photo. Only use it with other proof, such as the courier's confirmation. Never ask a buyer for their handover code.

**Cancellation requests**: read the buyer's reason. Enter the **Refund (K, if paid)** and a **Note to the buyer**, then **Approve cancellation** or **Decline**.

## 5. Payments

Payment requests that haven't settled (finance). For each one, **check with the payment provider first**. Choose **Close as not paid** only when the provider confirms no money was taken, and write what the provider said (at least a few words). Only the provider's confirmation can mark money as received: staff can't mark an order paid by hand.

## 6. Support: complaints and returns

**Complaints** (oldest first) show the ZC- reference, type, what the buyer wants, the order, the reply-by time and whether it's escalated.

1. Choose **Assign to me** so others know you have it.
2. Set the **Status**: Being looked into, Waiting for the seller, Resolved or Closed.
3. Write the **Finding (shown to the buyer)**. Tick **The complaint is upheld** when the buyer was right: upheld complaints count against the seller.
4. **Save**.

Reply within the promised time (see the reply hours in [Settings](#15-settings-owner); the help centre promises 2 working days). Outside routes for buyers: the CCPC for goods, ZICTA for couriers, the provider for payments.

**Returns**: set the status as the return moves (approved, declined, collected, received, refunded, replaced, repaired, closed). When refunding, enter the **Refund (K)** and **Refund by** (mobile money, bank, card or cash). Follow the [returns policy](../../help.html#returns).

## 7. Applications: sellers and riders

Choose **Sellers** or **Riders**, then a tab (To review, Awaiting applicant, Approved, Not approved, Withdrawn; riders also have In-person checks). Search by name, email, phone, town or PACRA. Waiting applications are listed oldest first.

**Sellers (catalogue):**

1. Check the business: the contact details, and the PACRA number on the PACRA register where one is given.
2. **Mark under review**, or **Ask for more information** with a **Message to the applicant**.
3. To approve: check the **Store ID** (lower-case letters, numbers and hyphens; it appears in web addresses and can't be changed later) and **Store name**, then **Approve and open store**. The applicant becomes the store's owner.
4. **Reject** asks for confirmation. The applicant sees your message, so be clear and polite.

**Riders (operations):** approve only after checking the NRC, licence, police clearance and references **in person**. Use **Invite to in-person checks** first, then **Checks passed: approve**.

## 8. Listings and sellers

**Reported by buyers**: compare the listing with the report (fake, not allowed, unsafe, misleading, wrong department or other). **Pause listing and close** hides it from buyers while you contact the seller; **Close as actioned** or **Dismiss** close the report. Add a note for the log.

**Waiting for review**: new and changed listings. **Approve** puts them live; **Reject** removes them. Check the photo is the real item, the facts are believable, the department is right, and nothing breaks the rules (no medicines, counterfeits or unsafe goods).

**Sellers**:

- **Verify** a seller only after checking their PACRA registration, ID and a physical or online presence. **Remove verification** if that changes.
- **Tax details**: enter the TPIN and tick **Registered for VAT** only after checking the TPIN and VAT registration on ZRA's record. A store that isn't registered must not charge VAT. Each store accounts to ZRA for VAT on its own sales; registered stores issue tax invoices through ZRA Smart Invoice.

## 9. Delivery prices

The prices buyers see in the cart and pay at checkout (operations): rates by courier, zone and speed (fee, kilograms included, price per extra kilogram, days), free-delivery rules, default parcel weight, where parcels start from, the same-day cut-off and towns, and closed days. Each change is saved to the database and logged with your name. Double-check figures before saving: buyers see them straight away.

## 10. Messages

WhatsApp and email messages to buyers, sellers and riders, by status: Waiting, Failed, Sent, Skipped. Handover codes are never shown. Operations can **Send again** for a failed or skipped message. A message that keeps failing usually means its WhatsApp template or email settings need fixing first: tell the owner rather than resending again and again.

## 11. Payouts

What each seller is owed once the buyer has the order and the hold has passed (finance). Tabs: Due, Held, Paid, Cancelled. **Download CSV** for your records.

To pay a seller:

1. Send the money by bank or mobile money **first**.
2. Enter the **Transfer reference**.
3. Choose **Record K… as paid** and confirm. The seller sees the payment and reference in their store insights.

## 12. Vouchers

Codes buyers enter in the cart. The server checks every code, its dates and limits when an order is placed.

- **New voucher** (catalogue): a code of 3 to 20 letters and numbers; a percentage (with an optional cap) or a kwacha amount; minimum spend; start and end dates (inclusive, Zambian dates); uses in all and per buyer; and **What buyers see**. Keep prices and terms accurate.
- **Change** or **Switch off** an existing voucher. A cancelled order gives its use back.
- Finance sees how much each code has given off, and on how much in sales.

## 13. Analytics

The full dashboard has 13 areas: executive overview, sales and revenue, financial, products and inventory, orders and deliveries, users and customers, customer care, marketing and conversions, geography, website traffic, system performance, security and audit, and data quality. The owner decides which roles see each area (**Dashboard settings → Who sees each area**). Finance and the owner set monthly targets. Each person can save up to 20 views. Buyers appear as "Account N" or "Guest" with the last four digits of the phone; open the order in Orders to see who a buyer is.

**Print / PDF** prints the tab you're on with the Zed Supply logo at the top and the "Last updated" time, without the menus and buttons. Pictures of charts (**PNG**, **SVG**) carry the logo and the chart's name, and **Excel** files (.xlsx) start with the Zed Supply Royal Signature, the area, the dates and the filters. If the logo fails to load, the picture or Excel download stops. Check your connection and try again. **CSV** and **JSON** files hold only the figures, so other programs can read them.

The **Payment** filter and the payment charts use the names buyers see at checkout: MTN MoMo, Airtel Money, Zamtel Mobile Money, Bank transfer, Card and Cash on delivery.

On staging, orders starting `ZS-FK` and complaints starting `ZC-FK` are made-up sample activity for trying the analytics, not real buyers. Don't contact them; they can be removed in one step.

Definitions of every figure are in `ANALYTICS.md` in the repository.

## 14. Staff (owner)

- Each staff member is listed with their roles and last action. Change the ticks and **Save roles**, or **Remove from staff** (they lose access straight away).
- **Add a staff member**: they must sign in to the shop once with their email first, so the account exists. Enter the email, tick at least one role, then **Add to staff**.
- **Lost phone**: remove the person's authenticator in Supabase (**Authentication → Users**, open the user, remove the factor). They set it up again at their next sign-in.
- Give each person only the roles their job needs.

## 15. Settings (owner)

How the shop charges and pays. Each change is logged with the value before it.

| Group | Settings |
| --- | --- |
| VAT | Registered for VAT; registration and TPIN checked on ZRA's record (online orders aren't accepted while VAT is on but not checked); rate; whether listed prices include VAT |
| Sellers | Commission (%); days to hold a payout after delivery |
| Paying | Cash on delivery limit (K) and delivered orders needed first; lay-by on or off, deposit (%) and weeks to finish paying |
| Support and staff | Hours to reply to a complaint; staff confirm sign-ins with an authenticator app; site address used in email links |
| Delivery promise | Late-parcel credit (% of its delivery fee, 0 to switch off); the hour after which orders count from the next working day |
| AI listing helper | On or off; drafts a day per person and for the whole shop (this caps the cost); usage for the last 30 days |

> Keep **Staff confirm sign-ins with an authenticator app** switched on. Turning it off lets anyone who gets into a staff email account use the admin.

## 16. Audit log

Every staff action, newest first (the owner sees everyone's; others see their own). Search by action, order, store or person; **Older** shows more; **Download CSV** exports the page shown.

## 17. Store insights for sellers

Sellers see their own figures in the shop's Seller Centre (**Store insights**). Staff can open any store's insights at `index.html#/insights/<store id>` when helping a seller. The figures are explained in the [seller manual](../guides/seller-manual.md#6-store-insights).

## 18. Security rules for staff

- Never ask anyone for a handover code, card number, security code or PIN.
- Never share your sign-in link, code or authenticator.
- Use the admin only on your own device; sign out on shared computers.
- Open buyer contact details only when you need them for the order.
- Anything that looks like fraud (a payment that doesn't match, a seller asking buyers to pay outside the shop, many orders from rotating phone numbers): tell the owner and write it in the log note.
- Every action is recorded in the audit log with your name.

## 19. Troubleshooting

| Problem | What to do |
| --- | --- |
| The sign-in link opens but doesn't sign me in | Open it in the same browser you asked from, within an hour, and ask again if needed |
| No email arrives | Check spam. Ask again after a minute. The built-in email sender sends only a few emails an hour |
| "There is no Zed Supply account for this email" | Sign in to the shop once with that email (**My Account**), then ask the owner to add you under **Staff** |
| "Too many sign-in emails have been sent in the last hour" | The built-in email sender allows only a few emails an hour for the whole shop. Wait an hour and try again |
| My authenticator code is refused | Check your phone's time is set automatically. If you've lost the phone, ask the owner to reset it |
| A section is missing from the menu | Your roles don't include it. Ask the owner |
| "Connect the database" | You're on the live admin, which isn't connected yet. Use staging |
| An action says it isn't allowed | The server checked your role and the order's state. Read the message; ask the owner if it looks wrong |
