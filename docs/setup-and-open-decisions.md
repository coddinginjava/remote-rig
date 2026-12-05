# RemoteRig Expert — Setup Guide, Environment Variables & Open Decisions

This document captures the baseline workspace reconnaissance, exact `.env.local` configuration checklist, and open commercial/technical decisions from [RemoteRig_Expert_Developer_Specification.md](../RemoteRig_Expert_Developer_Specification.md).

---

## 1. Workspace Baseline

- **Runtime:** Node.js `v26.14.0`, npm `11.21.3`
- **Source Specifications:**
  - `RemoteRig_Expert_Developer_Specification.md`
  - `RemoteRig_Expert_Build_Blueprint_and_Prompt_Pack.md`
  - `Implementation Checklist.md`
- **Architecture:** Single modular Next.js (App Router) + TypeScript application:
  - Customer Console, Expert Console, and Mobile-first `/rig` web client share one Next.js app with strict server-side role & tenant (`customerId`) enforcement.
  - Server-only business logic, billing, and Firestore writes run inside Next.js Route Handlers and Server Components via `firebase-admin`.

---

## 2. Exact Environment Variables for `.env.local`

Copy `.env.example` to `.env.local` (already created in the workspace root) and fill in your credentials.

### Phase 1 — Application & Firebase (Required for Auth & Database)

| Variable | Scope | Where to get it |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Public | `http://localhost:3000` for local development |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Public | Firebase Console -> Project Settings -> Your apps (Web) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Public | Firebase Console -> Web app config |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Public | Firebase Console -> Project Settings |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Public | Firebase Console -> Web app config |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Public | Firebase Console -> Web app config |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Public | Firebase Console -> Web app config |
| `FIREBASE_PROJECT_ID` | Server-only | Firebase Console -> Service Accounts JSON (`project_id`) |
| `FIREBASE_CLIENT_EMAIL` | Server-only | Firebase Console -> Service Accounts JSON (`client_email`) |
| `FIREBASE_PRIVATE_KEY` | Server-only | Firebase Console -> Service Accounts JSON (`private_key`, wrapped in quotes with `\n`) |

Optional local emulator overrides:
- `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`
- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`
- `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`

### Phase 3–4 — LiveKit Cloud (Required for Live Video/Audio)

| Variable | Scope | Where to get it |
|---|---|---|
| `LIVEKIT_URL` | Server-only | LiveKit Cloud -> Project Settings (`wss://...`) |
| `NEXT_PUBLIC_LIVEKIT_URL` | Public | Same `wss://...` WebSocket URL for browser WebRTC client |
| `LIVEKIT_API_KEY` | Server-only | LiveKit Cloud -> Keys |
| `LIVEKIT_API_SECRET` | Server-only | LiveKit Cloud -> Keys |

### Phase 5 — Stripe Test Mode (Required for Checkout, Credits, Usage & Invoices)

| Variable | Scope | Where to get it |
|---|---|---|
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Public | Stripe Dashboard (Test Mode) -> API keys (`pk_test_...`) |
| `STRIPE_SECRET_KEY` | Server-only | Stripe Dashboard (Test Mode) -> API keys (`sk_test_...` enforced at startup) |
| `STRIPE_WEBHOOK_SECRET` | Server-only | Stripe CLI (`stripe listen`) or Dashboard webhook signing secret (`whsec_...`) |
| `STRIPE_PRICE_STARTER_MONTHLY` | Server-only | Stripe Price ID for Starter ($299/mo demo default) |
| `STRIPE_PRICE_PROFESSIONAL_MONTHLY` | Server-only | Stripe Price ID for Professional ($999/mo demo default) |
| `STRIPE_PRICE_ENTERPRISE_MONTHLY` | Server-only | Stripe Price ID for Enterprise ($2,499/mo demo default) |
| `STRIPE_PRICE_CREDIT_PACK_BASIC` | Server-only | Stripe Price ID for 100-min pack ($135 demo default) |
| `STRIPE_PRICE_CREDIT_PACK_OPERATIONS` | Server-only | Stripe Price ID for 500-min pack ($600 demo default) |
| `STRIPE_PRICE_CREDIT_PACK_ENTERPRISE` | Server-only | Stripe Price ID for 1,500-min pack ($1,500 demo default) |
| `STRIPE_PRICE_STANDARD_MINUTE` | Server-only | Stripe Metered Price ID (populated after Phase 5 capability check) |
| `STRIPE_PRICE_EMERGENCY_MINUTE` | Server-only | Stripe Metered Price ID (populated after Phase 5 capability check) |
| `STRIPE_METER_STANDARD_EVENT` | Server-only | Default: `standard_expert_minute` |
| `STRIPE_METER_EMERGENCY_EVENT` | Server-only | Default: `emergency_expert_minute` |

### Configurable Operational & Billing Defaults

| Variable | Default | Notes |
|---|---|---|
| `BILLING_CURRENCY` | `USD` | ISO currency code |
| `AFTER_HOURS_UTC_START` | `18:00` | UTC start of automatic emergency window |
| `AFTER_HOURS_UTC_END` | `05:59` | UTC end of automatic emergency window |
| `RECONNECT_GRACE_SECONDS` | `120` | Reconnect grace window before ending paused/reconnecting session |
| `PREPAID_CREDIT_EXPIRY_DAYS` | `90` | Expiry for purchased prepaid credit packs |
| `QR_PAIRING_TTL_SECONDS` | `300` | Short-lived QR pairing token lifetime |
| `HEARTBEAT_INTERVAL_SECONDS` | `10` | Expected heartbeat cadence during active sessions |

---

## 3. Manual Setup Steps (Firebase, LiveKit, Stripe)

1. **Firebase Console:**
   - Enable **Authentication -> Email/Password**.
   - Enable **Firestore Database** and deploy `firestore.rules` (which deny direct client writes to privileged collections).
   - Register a Web App and copy `NEXT_PUBLIC_FIREBASE_*` into `.env.local`.
   - Generate a Service Account private key JSON and copy `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` into `.env.local`.
2. **LiveKit Cloud (before Phase 3):**
   - Create a project and copy `LIVEKIT_URL`, `NEXT_PUBLIC_LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` into `.env.local`.
3. **Stripe Test Mode (before Phase 5):**
   - Toggle **Test mode** ON in Stripe Dashboard and copy `pk_test_...` and `sk_test_...` into `.env.local`.
   - In Phase 5, we will inspect your Stripe account capabilities (country, Billing Meters, Credit Grants, Checkout, Invoicing) before configuring Price IDs.

---

## 4. Open Commercial & Technical Decisions (Using Configurable Spec Defaults Until Confirmed)

Per `RemoteRig_Expert_Developer_Specification.md` Section 13, the following remain configurable in code/settings rather than hardcoded:

1. **Emergency minutes vs. prepaid credits:** Whether emergency minutes deduct from standard credits (at 1:1 or monetary equivalent) or are always billed separately.
2. **Monthly minimum vs. prepaid packs:** Spec §3.7 defines monthly invoice = `max(Monthly Minimum, Net Usage Charges)` for subscription + metered usage.
3. **Emergency approval mode:** Immediate activation by allowed roles vs. optional Rig Supervisor approval workflow (configurable per customer in `/settings`).
4. **Reconnect grace behavior:** Per-disconnect 2-minute reset vs. 2-minute cumulative per session.
5. **Remote expert scoping:** Platform-wide Indian engineering service-provider pool vs. customer-assigned experts.
6. **Mobile `/rig` authentication:** Technician Firebase login + QR pairing vs. device-scoped pairing token.
7. **Stripe account country & currency:** India vs. US test account capabilities for Billing Meters and Credit Grants (verified in Phase 5).
