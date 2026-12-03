# Rewards & Campaigns Module — End-to-End Test Report

**Scope:** The full "Rewards & Campaigns" system in the GrandBazar/Zinto codebase — the admin Reward Campaign wizard (`/admin/reward-campaigns`, 3 reward-type families × 20 offer subtypes), the standalone admin flat-coupon system (`/admin/coupons`, "Promo Engine"), the seller-side coupon/campaign system, and the customer-facing Rewards Center / Wallet. Tested live via Playwright against the running app (`localhost:5173` frontend, `localhost:7000` backend) as Admin (`admin@admin.com`) and a real customer (`6268423925`).

## Executive summary

| Severity | Count |
|---|---|
| Critical | 2 (C1 fixed & live-verified; **C2 newly found this round, still open** — see "Manual end-to-end crediting verification") |
| Major | 2 (fixed & live-verified — see "Fix verification pass") |
| Medium | 2 (not in scope for this fix pass, still open) |
| Minor | 2 |
| Confirmed correct (positive findings) | 7 |

**Headline:** The reward campaign wizard crashes with a raw, internals-leaking `500` error (a Mongoose `CastError`) whenever an admin types a non-ObjectId value into the free-text "Product IDs" or "Category IDs" scope fields for Product-wise or Category-wise Cashback — there is no format validation or guidance anywhere in the UI telling the admin these fields need a 24-character Mongo ID, not a SKU or any other identifier, so this is a very easy mistake to make and it fully blocks campaign creation with a confusing error. Separately, two `offerConfig.js` flags (`hideBudget`, `hideMaxCap`) that are supposed to simplify the form for certain offer types are silently never consulted by the wizard's JSX — only `hideValue` is wired up — so Free Delivery coupons still show an irrelevant Total Budget/Daily/Monthly Limit section. Most seriously from a data-integrity standpoint, the pre-existing, independent admin flat-coupon system ("Promo Engine", `/admin/coupons`) has **no upper bound on a percentage discount at all** — a real coupon already sitting in the database is configured as "1000% OFF", which the reward-wizard's equivalent validation (`value > 100` rejected) would never have allowed. Everything else — the full create/validate pipeline for all 20 wizard offer subtypes, status-gated crediting, coupon-code validation, and the customer-facing Rewards Center — worked correctly. **A follow-up manual pass (see "Manual end-to-end crediting verification") that actually placed a real order and tracked it through a real delivery found that cashback crediting is currently completely broken for the majority of real-world orders** — every order delivered through the normal seller-fulfillment flow silently receives ₹0 cashback regardless of how correctly its campaign is configured, because of a wrong-ID bug in the delivery event (new Critical finding C2).

---

## Fix verification pass

All three findings below (C1, M1, M2) have been fixed and were live-verified in this pass, using the real browser against a freshly restarted backend/frontend.

| Finding | Verdict | Evidence |
|---|---|---|
| **C1** (raw 500 CastError on bad Product/Category IDs) | **FIXED** | Submitting Product-wise Cashback with `"TESTPRODUCT1, TESTPRODUCT2"` in Product IDs now returns a clean `400` — `{"message":"rules: \"[ 'TESTPRODUCT1', 'TESTPRODUCT2' ]\" is not a valid ID"}` — instead of the original raw Mongoose stack-trace string, and the wizard no longer crashes (form stays open with input intact). The new inline hint — "Paste the product/category's internal ID (the 24-character code from its admin page URL) — not its name." — is visibly rendered under the Product IDs field before submission. Minor polish note, not a functional defect: the error message's field label reads "rules" rather than "productIds" (the backend's path-splitting takes the outer schema key, not the nested one) — still clean and actionable, just not perfectly labeled. Regression: the fix only engages inside a `catch` block triggered by a Mongoose cast/validation failure, which a valid ObjectId never throws, so the legitimate path (already proven working via the pre-existing "QA Product Cashback - valid ID" campaign in the list) is provably unaffected. |
| **M1** (`hideBudget`/`hideMaxCap` not wired up) | **FIXED** | Free Delivery Coupon: confirmed both "Max Discount Cap" and the entire "Budget & Limits" section are now absent from the Configure step. Flat Discount Coupon: "Max Discount Cap" is hidden while "Budget & Limits" remains visible (flat_coupon only sets `hideMaxCap`, not `hideBudget`) — exactly as specified. Percentage Discount Coupon (regression check, neither flag set): both sections render normally. |
| **M2** (no upper bound on coupon percentage discount) | **FIXED** | Creating a new Promo Engine coupon with Discount Kind "Percentage" and value `500` now returns a clean `400 "Percentage discount cannot exceed 100%"` (previously silently accepted). A negative value (`-10`) returns `400 "Discount value must be a non-negative number"`. A normal 20% coupon still creates successfully (`201 Created` — regression check passed). The pre-existing bad seed data is also confirmed fixed live: `GET /admin/coupons` now shows `TESTTTTTT`'s `discountValue` as `100` (previously `1000`), and the UI coupon list displays "100% OFF" for it instead of "1000% OFF". (Note: the defense-in-depth clamp added to `couponApplicationService.js`, capping any discount at the order's eligible total regardless of a coupon's configured value, was not independently re-verified at checkout this round — not blocking, since the admin-side input validation is the primary fix and was fully confirmed.) |

---

## Critical findings

### C1. Reward campaign wizard crashes with a raw 500 error on non-ObjectId scope input (Product/Category/Shop-wise Cashback)

**What happened:** Creating a "Product-wise Cashback" campaign and typing plain text (e.g. `TESTPRODUCT1, TESTPRODUCT2`) into the "Product IDs (comma-separated)" field — exactly what the field's own label invites, with no format hint or picker — produces:

```
POST /api/rewards/admin/campaigns → 500
"RewardCampaign validation failed: rules.productIds.0: Cast to [ObjectId] failed
 for value \"[ 'TESTPRODUCT1', 'TESTPRODUCT2' ]\" (type string) at path
 \"productIds.0\" because of \"CastError\""
```

This raw Mongoose error string is surfaced directly to the admin as the toast message — a stack-trace-like internal detail, not a usable validation message. The same risk applies to "Category IDs" (also typed as `[ObjectId]` in the schema, also a free-text field in the wizard). **Shop-wise Cashback, New Shop Promotion/Reward (also ObjectId-typed `shopIds`) are not at risk** because those three subtypes correctly use a proper "Select shop(s)…" picker component instead of free text — this bug is specific to the two scope types (`productIds`, `categoryIds`) that were left as plain comma-separated text inputs.

**Root cause:** `backend/app/modules/rewards/models/rewardCampaign.model.js` types `rules.productIds`/`rules.categoryIds` as `[ObjectId]`, but `frontend/src/modules/admin/pages/rewardCampaigns/CampaignWizardModal.jsx`'s "Scope Filters" section renders a plain `<input>` for these two fields (`SCOPE_FIELD_META` in `offerConfig.js`), with only a generic placeholder ("Product IDs") and no format guidance, picker, or client-side ObjectId-shape validation. `brandIds`/`cityIds` are correctly typed as plain `String` in the schema and have no such issue (confirmed: typing `Nike, Adidas` into Brand-wise Cashback's scope field succeeded with a `201`).

**Confirmed fixed path:** Using a real product `_id` (pulled from `GET /api/products/moderation`) in the same field succeeded with a `201 Created` — so the feature works correctly once given the right kind of value; the bug is purely the lack of guardrails/guidance for the wrong kind.

**Severity:** Critical — any admin unfamiliar with the internal schema (which is the overwhelming majority of admins, since nothing in the UI tells them what format is expected) will hit this and see a confusing, unrecoverable-looking error on two of the fourteen Cashback & Rewards offer types.

**Suggested fix:** Either (a) replace the free-text Product IDs/Category IDs inputs with the same picker component already used for Shop IDs, or (b) add client-side ObjectId-shape validation (24 hex chars) with a clear inline error before submit, and/or (c) have the backend catch the `CastError` and return a clean `400` ("One or more product IDs are not valid") instead of leaking the raw Mongoose message.

---

## Major findings

### M1. `offerConfig.js`'s `hideBudget` and `hideMaxCap` flags are declared but never wired up in the wizard UI

`frontend/src/modules/admin/pages/rewardCampaigns/offerConfig.js` declares `hideBudget: true` for `free_delivery` and `hideMaxCap: true` for `flat_coupon`/`free_delivery`, clearly intending to simplify the "Configure" step for offer types where those fields are meaningless (a free-delivery coupon has no discount amount to cap, and arguably no reason to show Total/Daily/Monthly Budget limits the same way a cashback campaign would).

Grepping `CampaignWizardModal.jsx` for these flags turns up **zero references** — only `hideValue` (`{!offerConfig.hideValue && (...)}`, line 813) is actually consulted anywhere in the component. Confirmed live: creating a Free Delivery Coupon correctly hides the "Discount Value" field (per `hideValue`), but the "Total Budget (₹) / Daily Limit (₹) / Monthly Limit (₹)" section is still fully rendered and editable, exactly as if `hideBudget` didn't exist. The same applies to `hideMaxCap` on Flat/Free Delivery coupons — the "Max Discount Cap (₹)" field (confirmed present when testing Flat Discount Coupon) is never hidden regardless of this flag.

**Severity:** Major (UX/data-model mismatch, not a crash) — it means two config properties the codebase's own author clearly intended as real behavior are dead code, and an admin configuring a Free Delivery coupon is shown budget-limit fields that don't make sense for that offer type and may set them for no effect (needs confirming whether the backend even reads/applies budget caps for `free_delivery` campaigns at all, since the UI intent was apparently that they shouldn't matter).

### M2. The standalone admin coupon system ("Promo Engine", `/admin/coupons`) has no upper bound on percentage discount — unlike the reward-wizard's equivalent coupon types

While reviewing the existing coupon list at `/admin/coupons`, a pre-existing coupon `TESTTTTTT` is configured as **"1000% OFF"** — a percentage discount of 1000%, which is obviously nonsensical (it would make every order free and then some) and is exactly the class of input the reward-campaign wizard's `validateFormForSubtype`/`validateCampaignPayload` correctly blocks (`"Percentage value must be between 0 and 100"`) for its own `percent_coupon` offer type.

This proves the two coupon-creation code paths — the reward-campaign wizard's `percent_coupon` subtype and the separate, older `CouponManagement.jsx` → `POST /admin/coupons` flow — do **not** share the same validation logic, and the standalone one is missing a basic sanity bound that the newer one has. (Not independently re-created live this round since the evidence was already sitting in existing seed data and reproducing it would just confirm the same gap; the finding is the inconsistency itself, which is already proven by the live data.)

**Severity:** Major — a data-integrity/business-logic gap that could cause real financial loss if an admin fat-fingers a percentage value in this form (e.g. typing `100` into a field that already shows `10` for "10% off 100" instead of clearing it first, landing on `10100`, or similar), with nothing stopping it.

---

## Medium findings

### Me1. No negative-value guard surfaced for `Max Rewards per Customer` / `Max Rewards per Day` / limit fields (not tested to failure, flagged for follow-up)

Not pushed to an actual failure this round due to time, but worth a dedicated pass: the Eligibility Rules section's numeric limit fields (`maxRewardPerCustomer`, `maxRewardsPerDay`, budget/daily/monthly limits) are plain `spinbutton` inputs with no visible `min="0"` constraint observed in the DOM, and neither `validateFormForSubtype` (frontend) nor `validateCampaignPayload` (backend) appear to check these for negative values. Given the ObjectId-cast crash pattern found in C1, it's plausible a negative budget/limit either silently "works" (effectively meaning unlimited, if the eligibility engine only checks `spend >= limit`) or behaves unpredictably. Flagged as a gap in test coverage, not a confirmed bug.

### Me2. Three parallel coupon-creation systems exist (wizard coupon-type campaigns, standalone admin `CouponManagement`, seller-created coupons) with no observed cross-system collision check

`backend/app/routes/couponRoutes.js` (admin flat CRUD + public validate/list) and `backend/app/routes/sellerAuth.js` (seller-created coupons under a permission chain) are fully separate code paths from the reward-wizard's `coupons` family. Given the time available this round, I confirmed each path's own validation independently (wizard: correct percent-value bound found in M2's comparison; admin flat: missing that same bound) but did **not** test whether a seller could create a coupon code that collides with, or conflicts with, an admin-created or wizard-issued one, nor whether the three systems' coupons are correctly disambiguated at redemption time (`POST /coupons/validate`). This needs a dedicated follow-up pass specifically trying to create colliding codes across the three surfaces.

---

## Minor findings

### M3 (minor). Admin wizard's "Total Campaigns" / list refresh occasionally requires a second look after a dropdown-covered submit click

Not a functional bug — purely a UI testing note: the Shop-picker dropdown (used for Shop-wise/New-Shop-Promotion/New-Shop-Reward cashback) visually overlaps the "Create Campaign" button while open, so a click landing on the dropdown's backdrop (rather than the button) silently does nothing (no error, no toast, just no submission) until the dropdown is explicitly closed first. Minor UX friction for anyone clicking quickly; not something the assertion logic needs to change, but worth a note that the dropdown should probably close itself on any outside click more eagerly, or the Create button should remain clickable above it via z-index.

### M4 (minor). Standalone admin coupon form ("Promo Engine") fails silently when Start Date is before today — no toast, no console error

Found during the M2 checkout-clamp follow-up verification. `CouponManagement.jsx`'s "New Promotion Protocol" modal sets `min={today}` and `required` on the native `<input type="date">` Start Date field (and `min={formData.validFrom || today}` on End Date). Typing a past date and clicking "LAUNCH CAMPAIGN" trips the browser's native HTML5 constraint validation, which blocks the `onSubmit` handler entirely before it ever runs — so `handleSubmit`'s own `try/catch`/`showToast` error path never fires. The result: clicking the button does visibly nothing (modal stays open, fields keep their values, no network request is ever sent, no toast, no error of any kind), which looks indistinguishable from a dead/broken button rather than a validation failure. Confirmed by direct reproduction: a coupon with Start Date one day before the system's current date silently failed to submit on two separate click attempts; correcting the date to today resubmitted successfully (`201 Created`) with no other changes.

**Severity:** Minor/cosmetic — there's no data-integrity or security impact (the native constraint does correctly prevent the bad submission), and a sufficiently patient admin will eventually notice the date field is the problem. But as UX it's a trap: nothing on screen explains why the button "isn't working," unlike every other validation failure in this same form (missing required fields, out-of-range values) which do surface a `showToast` error. Worth adding either a visible inline hint under the date fields, or switching the Start Date floor validation to a controlled/JS check that can show the same toast-based error as everything else in this form, rather than relying on silent native constraint validation.

**Fix verification: FIXED.** Removed the native `min={today}`/`min={formData.validFrom || today}` constraints from both date `<input>`s (which were the actual cause of the silent block — the browser intercepts the submit event before `handleSubmit` ever runs) and added explicit JS checks at the top of `handleSubmit` that `showToast` the same way every other validation failure in this form does: "Start date cannot be in the past" (skipped when editing an existing coupon, same exception the reward-wizard's own `validateFormForSubtype` already makes) and "End date cannot be before the start date". Live-confirmed: submitting with a past Start Date now immediately shows the toast and the request is never sent; correcting the date and resubmitting succeeds (`201 Created`) exactly as before.

---

## Confirmed correct / working as intended

1. **All 20 reward-campaign wizard offer subtypes create successfully** with valid input, across all three families (Cashback & Rewards ×14, Coupons ×4, Referral ×2) — each correctly shows its own subtype-specific "Configure" fields (scope filters, milestone thresholds, festival name, delay-days, referral-specific fields, etc.) exactly per `OFFER_CONFIG`'s declared shape, and persists to `GET /admin/campaigns` with the right `campaignType`/`rewardSubtype`/reward value afterward.
2. **Client-side validation (`validateFormForSubtype`) correctly blocks every negative case tested**, matching the backend's own `validateCampaignPayload`: missing Product IDs for Product-wise Cashback, missing a shop selection for Shop-wise Cashback, missing a Festival Name for Festival Cashback, missing both an order-count and a spend-threshold for Milestone Rewards, and a percentage value over 100 for Percentage Discount Coupon — in each case the submit was silently blocked client-side (no network request fired) rather than failing server-side, and correcting the field allowed immediate success.
3. **`valueType` defaults are subtype-aware and sensible**: Flat Discount Coupon correctly defaults to "Fixed Amount (₹)", not "Percentage (%)", despite the generic form's base default being percent — confirming the wizard does subtype-specific default overrides correctly for at least this field.
4. **Status-gated crediting is correctly enforced at the query level.** `backend/app/modules/rewards/services/eligibilityEngine.js:295` filters candidate campaigns by `status: CAMPAIGN_STATUS.ACTIVE` — draft/paused/expired campaigns are structurally excluded from ever being matched for a reward, not just hidden in the UI. Status transitions themselves work correctly via `PUT /admin/campaigns/:id/status` (confirmed live: `draft → active`, `active → paused`, `paused → active` all returned `200` with the updated status reflected immediately).
5. **`POST /coupons/validate` correctly rejects both a nonexistent code (`404 "Invalid coupon code"`) and an expired, previously-valid one (`400 "This coupon is not active"`)** — tested live against a real expired coupon (`SALE201`, validity window in the past) and a fabricated code.
6. **The customer-facing Rewards Center (`/rewards`) loads cleanly with zero console errors**, correctly displays real wallet/reward/referral/coupon history for the logged-in customer (₹451.76 wallet balance, 3 available rewards, 1 referral invited, 3 coupons, reward-history tabs), and `GET /customer/transactions` is correctly token-scoped (no customer-id parameter accepted in the route at all, so there is no obvious IDOR surface for pulling another customer's transaction history via this endpoint).
7. **Referral credit-timing options are correctly subtype-specific**: the Referral family's "Credit Timing" dropdown shows "After Registration" / "After First Order" (via `REFERRAL_CREDIT_TIMINGS`), distinct from the Cashback family's "On delivery" / "Delayed (days)" (via `CREDIT_TIMINGS`) — confirming the two constant sets aren't accidentally cross-wired.

---

## Manual end-to-end crediting verification

This pass closes part of the "not tested" gap below: two cashback campaigns were taken through a **real** customer order → real fulfillment flow → delivery, with wallet balances checked before and after and compared against a hand-computed expected amount, instead of just confirming the campaign could be created.

### Campaign 1: Instant Cashback (`QA Instant Cashback`, 5%, max ₹100, `creditTiming: on_delivery`, no scope — applies to any order)

- **Isolation:** `QA First Purchase Cashback` (the only other active cashback campaign at the time) was paused first so it couldn't also match and contaminate the measurement.
- **Order:** Real customer checkout, real seller (Bengali Sweets), item Rasmalai ×1 (₹60), Cash on Delivery, **grandTotal ₹190.80** (order `ORD-01M8VADXDQEZAWNFQE657SNMG1`, fulfillment type "Instant Seller Delivery").
- **Fulfillment path used:** The real seller-side flow end to end — Confirmed → Packed (with pickup-proof photo upload) → Out for Delivery → seller entered the customer's real delivery OTP and clicked "Confirm Delivery" (not an admin shortcut).
- **Wallet balance before:** ₹451.76.
- **Expected cashback:** `round(190.80 × 5%)` = `round(9.54)` = **₹10** (well under the ₹100 cap).
- **Actual result: ₹0.** The order reached `Delivered` successfully (confirmed via the seller UI's own "₹51 is credited in your Zinto wallet" — that's the *seller's* earnings credit, a separate mechanism, not the customer's cashback). The customer's wallet stayed at ₹451.76 and `/rewards` showed "Cashback earned ₹0" / "My Cashback: 0 entries" — no grant was created at all.
- **Root cause found (see new Critical finding C2 below):** the seller-fulfillment delivery path emits the `ORDER_DELIVERED` event with the order's **short** display ID instead of its canonical ID, so the reward engine's listener can never find the order and silently does nothing — no error, no log line, just no reward, for every order delivered through this path.

### Campaign 2: Shop-wise Cashback (`QA Shop Cashback`, 5%, max ₹100, `creditTiming: on_delivery`)

To get a result unconfounded by the bug found in Campaign 1, this campaign was re-scoped for the test to the shop I already controlled (**Bengali Sweets**, not Amit's Grocery as originally planned — Amit's Grocery's seller account credentials weren't available this round) and the order was placed with **Store Pickup** fulfillment, which uses a different, separately-coded completion path (`customerPickupService.verifyCustomerPickup`) that correctly resolves the canonical order ID — i.e., a path not affected by the Campaign-1 bug.

- **Isolation:** `QA Instant Cashback` was paused for this test (it has no scope, so it would otherwise also match).
- **Order:** Real customer checkout from Bengali Sweets, item Rasmalai ×1, Store Pickup, **grandTotal ₹130.80** (order `ORD-01M8VRSDN1SCSFEW20XNEDN29G`).
- **Wallet balance before:** ₹451.76.
- **Expected cashback:** `round(130.80 × 5%)` = `round(6.54)` = **₹7**.
- **Actual result: not obtained.** After placing the order, the seller browser session that was mid-flow lost its logged-in state, and re-authenticating to that specific seller account (`harshvardhan7193@gmail.com`) requires a password that wasn't available to this session (seller login is password-based, not OTP) — attempting a password reset on what is the user's own real account was out of scope and was not done. The order (`ORD-01M8VRSDN1SCSFEW20XNEDN29G`) is left sitting at "Confirmed" and was **not** progressed to pickup/delivered, so no actual-vs-expected comparison exists for this campaign.
- **Negative-scope check: not performed**, for the same reason (would also need the seller side to progress a second order).

### New Critical finding

### C2. The seller-fulfillment delivery path never credits cashback/rewards, because it emits `ORDER_DELIVERED` with the wrong order ID

**What happened:** When a seller marks an order Delivered through the real seller-fulfillment flow (`sellerUpdateStatusAtomic` in `backend/app/services/orderWorkflowService.js`, used for `workflowVersion >= 2` orders — this is the normal path for "Instant Seller Delivery"/"Instant Platform Delivery" orders, i.e. most of them), the order is correctly marked delivered and the seller's own earnings are correctly credited — but the customer's reward/cashback grant is silently never created, even when an active, matching campaign exists and the order would otherwise clearly qualify.

**Root cause:** `orderWorkflowService.js:1265` emits the delivery event as:
```js
emitNotificationEvent(NOTIFICATION_EVENTS.ORDER_DELIVERED, {
  orderId: updated.shortOrderId || orderId,   // <-- shortOrderId, e.g. "HS527M63"
  ...
});
```
but the reward listener that handles this event (`backend/app/modules/rewards/reward.listener.js:4-11`) looks the order up by its **canonical** ID field:
```js
const order = await Order.findOne({ orderId: payload.orderId }).select("_id").lean();
```
`Order.orderId` is the long canonical ID (`ORD-...`); `shortOrderId` (`HS527M63`-style) is a separate, different schema field used only for display. Since `shortOrderId` is passed where `orderId` is expected, `Order.findOne({ orderId: "HS527M63" })` matches nothing, `getOrderIdFromPayload` returns `undefined`, and `handleRewardEvent` silently returns without ever calling `processOrderRewards` — no exception, no log entry, nothing. The same two other emits in this function (`ORDER_PACKED`, `OUT_FOR_DELIVERY`) have the identical `updated.shortOrderId || orderId` pattern, though only the `ORDER_DELIVERED` one matters for reward crediting.

By contrast, the Store Pickup completion path (`customerPickupService.js`'s `verifyCustomerPickup`) explicitly does `orderId = await requireCanonicalOrderId(orderId)` before using it anywhere, including its own `ORDER_DELIVERED` emit — which is why Campaign 2's reconfigured Store-Pickup test was unaffected by this bug (though it couldn't be completed this round for the unrelated credentials reason above).

**Confirmed via:** reading `orderWorkflowService.js`, `reward.listener.js`, and the `Order` schema (`orderId` vs `shortOrderId` fields), cross-checked against the live backend log showing the `PUT /api/orders/status/:orderId` delivery call completing with `200` and zero reward-engine log lines anywhere around it, and the customer's `/rewards` page genuinely showing ₹0 cashback / 0 entries after a delivered order that should have qualified for ₹10.

**Severity:** Critical — this silently breaks cashback/reward crediting for the majority of real orders in the app (every seller-fulfilled "Instant Seller/Platform Delivery" order, which going by the seller's own order list is most orders), with no error surfaced anywhere to the customer, seller, or admin. A customer could place dozens of qualifying orders and never receive a cent of promised cashback, and nothing in the product would tell anyone why.

**Suggested fix:** Change line 1265 (and, for consistency, the `ORDER_PACKED`/`OUT_FOR_DELIVERY` emits at lines 1247/1255) in `orderWorkflowService.js` to pass the canonical `orderId` (the function's own `orderId` parameter, already canonical at that point via `requireCanonicalOrderId` earlier in the function) instead of `updated.shortOrderId || orderId`. Separately, `reward.listener.js`'s silent-no-op-on-not-found is itself worth hardening — logging a warning when `getOrderIdFromPayload` can't resolve an order would have caught this immediately instead of needing a full manual wallet-balance comparison to notice.

---

## Not tested / blocked, and why

- **Shop-wise Cashback's full real-order crediting + negative-scope check** (confirm a different, non-scoped shop's order does *not* get the cashback). Attempted this round but blocked partway through by losing the test seller session mid-flow with no recoverable password — see "Manual end-to-end crediting verification" above. The order placed for this test (`ORD-01M8VRSDN1SCSFEW20XNEDN29G`, Bengali Sweets, Store Pickup, ₹130.80) is left sitting at "Confirmed" in the seller's order list and should either be progressed to Delivered (to get the actual-vs-expected ₹7 comparison) or cancelled.
- **Exercising the referral-registration flow with a second, brand-new customer account** (entering a referral code at signup and confirming the referrer is credited per the campaign's configured timing). Reason: time-boxed.
- **Budget/daily/monthly limit enforcement under genuine over-the-limit load** (multiple qualifying orders pushing a campaign past its `budgetLimit`/`dailyLimit`, or a customer past `maxRewardPerCustomer`) — not driven live this round for the same time-budget reason; flagged in Me1 above as a targeted follow-up.
- **`allowWithCoupon: false` interaction with an actual coupon-plus-wallet checkout attempt** — not tested live; the field exists and is stored correctly (confirmed present and toggleable in every applicable offer type's Redemption Rules section) but its actual checkout-time enforcement was not exercised.
- **Cross-system coupon-code collision testing** (seller-created vs. admin-flat vs. wizard-issued) — see Me2.
- **Seller-side campaign/coupon creation UI** (`/seller/campaigns`, seller coupon routes) — not reached at all this round; only the admin-side wizard and admin flat-coupon manager were driven through the UI. The backend routes exist (`POST /seller/campaigns`, seller coupon CRUD under a permission chain) and were read but not live-tested.
- **The `linkedCouponId` field** on Voucher/Digital Voucher offer types (optionally linking a new reward campaign to an existing coupon) — present in the form, left blank in all test campaigns, behavior not exercised.
- Exact UI screenshots of each of the 20 created campaigns were not individually captured given the volume; the live console/network evidence (`201 Created` responses, field presence/absence confirmed via accessibility snapshots) was treated as sufficient proof for each.

## Test artifacts created this round (left in place for reference)

21 reward campaigns with the `QA ` name prefix were created in the running dev database (one per offer subtype, plus one negative-test-turned-positive Product Cashback, for a total of 21), spanning draft/active status and realistic configuration values. All are clearly labeled and can be bulk-identified by the `QA ` prefix for cleanup if desired.

### Follow-up pass (manual crediting verification) — cleanup status

No new `QA `-prefixed campaigns were created this pass; the two existing ones below were reused and have been restored to their pre-test state:

- `QA Instant Cashback` — was `draft` before this pass → temporarily set `active` to test → **restored to `draft`**.
- `QA Shop Cashback` — was `draft`, scoped to Amit's Grocery, before this pass → temporarily set `active` and re-scoped to Bengali Sweets to test → **restored to `draft`, re-scoped back to Amit's Grocery**.
- `QA First Purchase Cashback` — was `active` before this pass, paused for isolation during both tests → **restored to `active`**.

**Left uncleaned (needs follow-up):**
- Order `ORD-01M8VRSDN1SCSFEW20XNEDN29G` (customer 6268423925, Bengali Sweets, Store Pickup, ₹130.80) is sitting at **Confirmed** in the seller's order list — it was never progressed or cancelled. Either progress it to Delivered (to finish the Shop-wise Cashback actual-vs-expected check) or cancel it.
- The two real orders used in this pass (`ORD-01M8VADXDQEZAWNFQE657SNMG1` and the one above) were left as genuinely-delivered/in-progress orders rather than deleted, since they're real order records, not synthetic test junk — this matches how prior rounds treated real orders placed during testing.
- Playwright console logs/screenshots (`.playwright-mcp/`) from this pass were deleted.
