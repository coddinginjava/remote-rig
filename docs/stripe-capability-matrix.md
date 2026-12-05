# Stripe Sandbox Capability Matrix

**Verified Account:** `acct_1UidiHLGpjhDbllc` (Test Mode / Sandbox)  
**Verified Date:** 2026-12-05  
**Account Country / Default Currency:** `US` / `usd`

---

## Verified Capabilities

| Capability | API Check Performed | Sandbox Status | Notes & Implementation Path |
|---|---|---|---|
| **Account & Currency** | `stripe.accounts.retrieve()` | **Verified (`US` / `usd`)** | Sandbox account ready for USD pricing; live-mode `charges_enabled` is `false` (expected for unactivated test/sandbox accounts). |
| **Stripe Checkout** | `stripe.checkout.sessions.list()` | **Supported** | Supports `mode: "subscription"` (per-device 10h/25h/50h plans) and `mode: "payment"` (mix-and-match 3h/10h/15h credit cart). |
| **Products & Prices** | `stripe.products.list()`, `stripe.prices.list()` | **Supported (0 created yet)** | Empty sandbox; idempotent provisioning script/service will create Products & Prices on first sync or setup. |
| **Billing Meters** | `stripe.billing.meters.list()` | **Supported** | Native `billing.meters` API is enabled; will create `standard_expert_minute` and `emergency_expert_minute` meters for metered overage billing. |
| **Billing Credit Grants** | `stripe.billing.creditGrants.list()` | **Supported** | Native `billing.creditGrants` API is enabled; paired with our per-device application credit ledger (Plan Hours first with 90-day rollover, then Extra Credit Hours). |
| **Stripe Tax (`automatic_tax`)** | `stripe.tax.settings.retrieve()` | **Pending (`head_office: null`)** | `automatic_tax: { enabled: true }` will error until Head Office is configured in Dashboard -> Tax -> Settings. **Selected Path:** Use `billing_address_collection: "required"` + `customer_update: { address: "auto", name: "auto" }` with explicit country-mapped Stripe `TaxRate` objects (`stripe.taxRates.create`). |
| **Invoicing** | `stripe.invoices.list()` | **Supported** | Recurring subscription invoices + metered overage line items + itemized session breakdown report. |
| **Webhooks** | `STRIPE_WEBHOOK_SECRET` configured | **Configured** | Verified via `stripe.webhooks.constructEvent(rawBody, signature, secret)` with idempotency persisted in `stripeEvents`. |
