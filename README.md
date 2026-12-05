# RemoteRig Expert

Remote technical assistance and usage-based billing platform for offshore oil and gas operations, built with Next.js (App Router), TypeScript, Tailwind CSS, Firebase Auth/Firestore, LiveKit Cloud, and Stripe Test Mode.

## Prerequisites

- Node.js `>= 20` (verified on `v26.14.0`)
- npm `>= 10` (verified on `11.21.3`)
- Firebase project (Authentication Email/Password + Firestore)
- LiveKit Cloud project (required starting Phase 3)
- Stripe Test Mode account (`sk_test_...` enforced; required starting Phase 5)

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   - Copy `.env.example` to `.env.local` (or edit the existing `.env.local`).
   - Fill in your Firebase Web (`NEXT_PUBLIC_FIREBASE_*`) and Admin (`FIREBASE_*`) credentials.
   - See `docs/setup-and-open-decisions.md` for full setup details.
3. Deploy `firestore.rules` to your Firebase project so direct client access to privileged collections is denied.

## Commands

- **Run development server:** `npm run dev`
- **Type-check:** `npm run typecheck`
- **Lint:** `npm run lint`
- **Run automated tests:** `npm test`
- **Production build:** `npm run build`
- **Start production server:** `npm run start`

## Stripe Billing & Test Clock Setup

- Configure `STRIPE_SECRET_KEY=sk_test_...`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...`, and `STRIPE_WEBHOOK_SECRET=whsec_...` in `.env.local`.
- Set `ENABLE_STRIPE_TEST_CLOCK_CONTROLS=true` (non-production only) to enable the Billing page's **Simulate Monthly Auto-Renewal (+31 Days)** Stripe Test Clock control.
- To forward local Stripe webhooks (for async `invoice.paid`, `invoice.finalized`, and `invoice.payment_failed` events), run:
  ```bash
  stripe listen --forward-to localhost:3000/api/stripe/webhook
  ```

## Health Check

Visit `http://localhost:3000/api/health` to inspect runtime billing config and integration readiness (`firebaseClient`, `firebaseAdmin`, `livekit`, `stripe`).
