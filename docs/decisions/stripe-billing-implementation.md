# Decision Record: Per-Device Plans, Credit Cart & Stripe Billing Architecture

## 1. Confirmed Commercial Rules

1. **Per-Device Monthly Plans (Assigned Right After Pairing):**
   - `pack_10h`: **10 Hours / month** — `$699.00/mo` (`69900` cents)
   - `pack_25h`: **25 Hours / month** — `$1,649.00/mo` (`164900` cents)
   - `pack_50h`: **50 Hours / month** — `$2,999.00/mo` (`299900` cents)
   - Overage base rate (configurable): `$75.00/hr` = `$1.25/min` (`125` cents/min) standard; `$2.50/min` (`250` cents/min) emergency.
2. **Prepaid Extra Credit Packs (Mix-and-Match Cart):**
   - `credit_3h`: **3 Hours** — `$225.00` (`22500` cents)
   - `credit_10h`: **10 Hours** — `$700.00` (`70000` cents)
   - `credit_15h`: **15 Hours** — `$975.00` (`97500` cents)
   - Rig Supervisor requests any `N` hours for a device; Billing Admin approves/rejects and selects any combination/quantities of 3h/10h/15h packs in a cart for a single Stripe Checkout payment.
3. **Carry-Forward & Consumption Policy:**
   - Unused **Plan Hours** carry forward into the next billing cycle with a **90-day expiry** (`plan_rollover`).
   - Consumption order: **Plan Hours first** (earliest-expiring bucket first: `plan_rollover` -> current `plan_monthly`), then **Extra Credit Hours** (`extra_credit`).
   - **Emergency Rate (`18:00–05:59 UTC` or authorized emergency flag):** Deducts **2× minutes/hours** from the device's hour balance (1 emergency minute = 2 credit minutes deducted).
   - **Non-Interruption:** Never terminate an active call if device hours reach zero; continue the call and record excess usage as **Overage**.
   - **Overage Auto-Billing (Option A):** Monthly subscription bills recurring base price upfront; finalized overage minutes beyond Plan + Extra Credits are submitted to Stripe Billing Meters (`standard_expert_minute` / `emergency_expert_minute`) and collected automatically on the next monthly Stripe invoice.
4. **Visibility Rules:**
   - **Billing Admin:** Sees **Plan Hours** and **Extra Credit Hours** separately per device, plus invoices and supervisor top-up requests.
   - **Rig Supervisor:** Sees pending hours per device and requests `N` additional hours.
   - **Rig Technician (`/rig` HUD):** Sees **Total Hours** remaining for their device only.
5. **Address & Country Taxes:**
   - First Checkout requires billing address (`billing_address_collection: "required"`) and saves it on the Stripe Customer (`customer_update: { address: "auto", name: "auto" }`).
   - Subsequent Credit Cart Checkouts auto-fill the saved Stripe Customer billing address and apply country-mapped Stripe `TaxRate`s (with an automatic upgrade path to Stripe Tax if `tax.settings.status` becomes `"active"`).

---

## 2. Worked Numerical Example (No Double Charging)

- Device `dev_glasses_001` (`BRENT ALPHA · Primary Helmet POV`) has `pack_10h` (`600` plan minutes) + `credit_3h` (`180` extra credit minutes) = `780` total minutes (`13.00 hrs`).
- Session runs **12m 20s** in standard hours (`09:00–09:12:20 UTC`) and **5m 10s** after supervisor flags emergency (`09:12:20–09:17:30 UTC`):
  - Standard segment: `ceil(740 / 60) = 13` billable minutes -> `13` credit-minutes deducted from **Plan Hours**.
  - Emergency segment: `ceil(310 / 60) = 6` billable minutes -> `6 × 2 = 12` credit-minutes deducted from **Plan Hours**.
  - Total deducted: `25` minutes from Plan Hours (`575` plan minutes + `180` extra credit minutes remaining = `755` total minutes = `12.58 hrs`).
  - **Stripe Meter Submission:** `0` overage minutes submitted (`0` double charge, because the monthly subscription already covers Plan Hours and Extra Credits were paid upfront).
- If the device instead had only `10` total minutes left and ran `13` standard minutes:
  - `10` minutes consumed from device wallet -> `3` minutes recorded as **Overage**.
  - Only the **`3` overage minutes** (`3 × $1.25 = $3.75`) are submitted to the Stripe `standard_expert_minute` meter for the next monthly invoice.
