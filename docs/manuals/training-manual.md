<img src="../../assets/brand/logo-print.png" alt="Zed Supply Royal Signature, Everything Within Reach" width="260">

# Zed Supply training manual

For whoever trains new Zed Supply staff and new sellers, and for the people being trained. Each session has goals, a hands-on exercise and a checklist to sign off. Last updated 29 December 2026.

On a phone, ask trainees to find the silver icons for location (diamond-centred pin), My Account (person), Wishlist (comet) and Cart (two wheels). Have them save an item and check that its comet turns gold.

> Train on practice data, never on real orders. The practice admin and the sample shop below save nothing and send nothing.

## How to use this manual

- **New staff**: everyone takes sessions S1 and S2, then the sessions for their roles (S3 to S7). Allow about an hour per session.
- **New sellers**: sessions T1 to T4, then the [seller manual](../guides/seller-manual.md) as their reference.
- After each session, the trainee completes the checklist with the trainer watching. Keep the signed checklists.
- The reference for every screen is the [staff admin manual](staff-admin-manual.md).

## The practice admin

The practice admin is the real admin panel with sample data, running on the trainer's computer. Nothing is saved or sent, and it never runs on the public sites.

1. On a computer with the project and Node.js installed, open a terminal in the project folder.
2. Run `node scripts/preview-admin.cjs` (or `npm run preview:admin` where npm scripts are allowed). The admin opens in the browser with a gold "preview" banner.
3. To see another role's view, add the role: `node scripts/preview-admin.cjs operations` (or `support`, `catalogue`, `finance`). With no role you see the owner's view.
4. **Leave preview** on the banner turns it off. Press Ctrl+C in the terminal to stop.

When someone saves in the practice admin, they see "Preview: nothing is saved". That's expected.

The analytics in the practice admin show six months of made-up orders, payments, refunds, deliveries, reviews and complaints, so every chart has something to explain. The last 7, 30 and 90 days each have their own figures; other periods show the nearest of these. To practise on the real staging admin with the same kind of figures, ask your developer to load the staging sample activity (and to remove it afterwards).

## The practice shop

For buyer and seller sessions, use the sample shop: add `?demo=1` to the shop's address, for example `https://nindejr.github.io/zedsupply/index.html?demo=1`. Sample products are labelled. Carts, orders and seller listings stay in that browser; **Manage saved data** (`#/device`) clears them.

## Staff sessions

### S1. Zed Supply and the shop (everyone)

**Goals:** understand what buyers and sellers see, and how an order travels.

**Exercise** (practice shop):

1. Set your town with the pin at the top.
2. Find a product with options (colour or size), choose one, and add it to the cart.
3. Go to checkout and read every step without sending.
4. Read the [help centre](../../help.html): ordering, delivery, payments, returns, complaints.
5. Open the [buyer guide](../guides/buyer-guide.md) and the [seller manual](../guides/seller-manual.md).

**Checklist**

- [ ] Explains how a buyer orders today (WhatsApp) and what changes with accounts
- [ ] Explains the handover code, and that staff never ask for it
- [ ] Names the three things never asked for: card number, security code, PIN
- [ ] Knows the 7-day return window and the 2-working-day complaint reply promise

### S2. Signing in and staying safe (everyone)

**Goals:** sign in to the staging admin with the two steps; follow the security rules.

**Exercise** (staging admin, with the trainee's own staff account, set up by the owner first):

1. Sign in with the emailed link, in the same browser.
2. Set up the authenticator app and enter its code.
3. Sign out and sign in again with the app code.
4. Open the **Audit log** and find your own sign-in actions.

**Checklist**

- [ ] Signs in without help
- [ ] Knows what to do if the phone is lost
- [ ] Reads the [security rules](staff-admin-manual.md#18-security-rules-for-staff) back in their own words

### S3. Operations: orders and delivery

**Practice admin:** `node scripts/preview-admin.cjs operations`

**Exercise:**

1. From the Dashboard, open **To confirm** and pick an order. Read the summary, items and parcels.
2. Confirm it, mark it dispatched, then delivered. Explain when **Mark delivered** is acceptable without a handover code.
3. Find an order with **Fee to quote** and set a delivery fee with a note.
4. Open a **Cancellation requested** order. Approve it with a refund amount and a note to the buyer.
5. Open **Delivery prices**. Explain each rate's fields; don't save.
6. Open **Messages → Failed**. Explain when to **Send again** and when to tell the owner instead.
7. Open **Applications → Riders** and explain the in-person checks.

**Checklist**

- [ ] Works through the order tabs in the right order
- [ ] Quotes a delivery fee with a log note
- [ ] Handles a cancellation correctly, with and without a payment
- [ ] Knows rider approval needs NRC, licence, police clearance and references checked in person

### S4. Support: complaints and returns

**Practice admin:** `node scripts/preview-admin.cjs support`

**Exercise:**

1. Open **Support**. Assign the oldest complaint to yourself.
2. Write a finding a buyer would understand. Decide whether it's upheld, and why.
3. Move a return from approved to received to refunded, with the refund method.
4. Role-play: a buyer is angry about a late parcel. Explain the late-parcel credit and the next steps.

**Checklist**

- [ ] Assigns, updates and closes complaints
- [ ] Writes clear, polite findings with no blame or jargon
- [ ] Applies the returns policy (faulty versus change of mind; items that can't be returned)
- [ ] Knows the outside routes: CCPC, ZICTA, the payment provider

### S5. Catalogue: sellers, listings and vouchers

**Practice admin:** `node scripts/preview-admin.cjs catalogue`

**Exercise:**

1. Open **Applications → Sellers**. For one application, say what you'd check on the PACRA register, then ask for more information with a message.
2. Approve another, choosing a good store ID.
3. In **Listings**, review a waiting listing: approve or reject, and say why. Handle a buyer report by pausing the listing.
4. In the **Sellers** table, explain when to verify a seller and when to turn VAT on.
5. In **Vouchers**, create a percentage voucher with a cap, a minimum spend, dates and a per-buyer limit. Then switch it off.

**Checklist**

- [ ] Checks a business before approving it
- [ ] Applies the listing rules (no medicines, counterfeits or unsafe goods; real photos; believable facts)
- [ ] Sets VAT on a store only after checking ZRA's record
- [ ] Creates a voucher with accurate wording

### S6. Finance: payments and payouts

**Practice admin:** `node scripts/preview-admin.cjs finance`

**Exercise:**

1. Open **Payments**. Explain why a request is closed only after the provider confirms no money was taken.
2. Open **Payouts → Due**. Walk through paying a seller: send first, then record the reference.
3. Download the payouts CSV.
4. Open **Analytics**: the financial area and the monthly targets.

**Checklist**

- [ ] Never marks anything paid without the provider's confirmation or a real transfer
- [ ] Records payouts with the transfer reference
- [ ] Explains net sales, refunds and commission in the analytics

### S7. Owner

**Practice admin:** `node scripts/preview-admin.cjs` (owner view)

**Exercise:**

1. **Staff**: add a staff member with one role, change roles, and remove them.
2. **Settings**: explain each group; change nothing.
3. **Analytics → Dashboard settings**: decide which roles see each area.
4. Read the [owner handbook](owner-handbook.md), especially "Before launch: still to do".

**Checklist**

- [ ] Gives each person only the roles they need
- [ ] Knows how to reset a lost authenticator
- [ ] Knows which settings must match the seller agreement

## Seller sessions

Use the practice shop's Seller Centre (`index.html?demo=1#/seller`) and choose a sample store.

### T1. Opening a store

1. Read the [Apply to sell](../../index.html#/sell) form together. Prepare the business details and PACRA number.
2. Go through the seller manual's team roles. Decide who in the business gets which role.

**Checklist:** [ ] knows what can't be sold · [ ] has chosen team roles

### T2. A great listing

1. In the sample Seller Centre, choose **Add a product**.
2. Add a square photo of a real item, a clear title, the right department, options with stock, condition and key features.
3. View the product page as a buyer would.

**Checklist:** [ ] real photos with descriptions · [ ] honest condition notes · [ ] options and stock correct

### T3. Orders, delivery and handover

1. Walk through the fulfilment events: packed, dispatched (with tracking), delivered or collected.
2. Practise asking for the handover code only when the parcel is in the buyer's hands.
3. Read the shipping tips in the help centre.

**Checklist:** [ ] knows when buyer contact opens and closes · [ ] knows what to do without the code · [ ] chooses licensed couriers

### T4. Insights, prices and getting paid

1. Read the seller manual's store insights section together. Explain views, baskets and orders, and what to do when each is low.
2. Explain price limits, scheduled prices and cheaper-elsewhere alerts.
3. Explain the payout hold and how payouts are recorded.
4. Try the stock planner and earnings calculator.

**Checklist:** [ ] reads the insights page · [ ] sets sensible price limits · [ ] knows when payouts become due

## Keeping this manual current

Whenever a screen, role or rule changes, update the matching session and checklist in the same change. If an exercise no longer works in the practice admin, fix the exercise rather than skipping it.
