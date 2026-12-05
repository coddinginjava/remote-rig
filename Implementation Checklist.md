# RemoteRig Expert — Implementation Checklist (`todo.md`)

**Source Reference:** `RemoteRig_Expert_Developer_Specification.md` & `RemoteRig_Expert_Build_Blueprint_and_Prompt_Pack.md`
**Core Principle:** Build incrementally in vertical slices. Keep video transport decoupled from billing, enforce all timing and financial rules on the server, and verify Stripe test-account capabilities before building dependent features.

---

## Phase A: Foundation & Domain Contracts (Prompts 0–2)

### 0. Repository Reconnaissance & Baseline
- [ ] Inspect existing workspace directory structure, package manifests, runtime versions, and Git status.
- [ ] Identify existing package manager and establish formatting, linting, type-check, and test commands.
- [ ] Create `docs/implementation-status.md` documenting initial baseline, architecture decisions, environment variable names, and unresolved product parameters.
- [ ] **Checkpoint:** Baseline documentation committed; repository runs cleanly.

### 1. Project Foundation & Validated Configuration
- [ ] Configure strict TypeScript settings across workspace/modules.
- [ ] Set up consistent code formatting (e.g., Prettier) and linting (e.g., ESLint).
- [ ] Implement runtime environment variable validation at startup using a schema library (e.g., Zod).
- [ ] Create `.env.example` with required variable names, descriptions, and safe placeholders (no real secrets).
- [ ] Enforce strict separation between public client variables and server-only secrets.
- [ ] Implement a minimal `/api/health` endpoint or equivalent application health check.
- [ ] Write unit tests verifying valid configuration loads and missing required values fail fast with clear errors.
- [ ] Update `README.md` with exact install, configure, run, lint, type-check, and test commands.
- [ ] **Checkpoint:** Clean environment setup verified; health check, lint, type-check, and tests pass.

### 2. Shared Domain Contracts & State Machine
- [ ] Define core domain types and identifiers: `Customer`, `User`, `Role`, `Rig`, `Device`, `Session`, `BillingSegment`, and `Currency` (using integer minor units and ISO currency codes).
- [ ] Define enumerations for `SessionStatus` and `RateType` (`standard`, `emergency`).
- [ ] Create runtime validation schemas for API request/response boundaries.
- [ ] Standardize API success and non-sensitive error response envelopes.
- [ ] Implement the pure session state-transition validator (`Requested` $\rightarrow$ `Accepted` $\rightarrow$ `Connecting` $\rightarrow$ `Active` $\leftrightarrow$ `Paused`/`Reconnecting` $\rightarrow$ `Ended` $\rightarrow$ `Finalized` $\rightarrow$ `Invoiced`, plus `Cancelled`/`Failed` paths).
- [ ] Write comprehensive unit tests for schema validation and all valid/invalid state transitions.
- [ ] Export contracts from a single shared module and wire into an active route/consumer.
- [ ] **Checkpoint:** Domain contracts compile, are actively imported, and pass unit tests.

---

## Phase B: Identity, Tenancy & Shell (Prompts 3–4)

### 3. Firebase Authentication & Customer Tenancy
- [ ] Initialize Firebase Admin SDK on the server using validated environment variables.
- [ ] Configure Firebase Client SDK in the web application.
- [ ] Build server-side authentication middleware/helper to verify Firebase ID tokens.
- [ ] Implement `customers` and `users` database repositories.
- [ ] Derive `customerId` and user roles exclusively from trusted server records (never trust client-supplied tenant IDs or roles).
- [ ] Implement RBAC checks supporting: `technician`, `remote_expert`, `rig_supervisor`, `customer_billing_admin`, and `platform_admin`.
- [ ] Build minimal sign-in/sign-out UI and a protected profile view showing authenticated user, company, and role.
- [ ] Configure Firestore security rules denying direct client read/write access to privileged billing, ledger, and session records.
- [ ] Write automated tests (emulator-backed) verifying 401 on unauthenticated access, role enforcement, and strict cross-tenant isolation.
- [ ] Document Firebase setup and local emulator configuration in `README.md` or `docs/`.
- [ ] **Checkpoint:** Two separate test customer accounts verified; cross-tenant data access is blocked.

### 4. Customer Console Shell & Role-Aware Navigation
- [ ] Build a responsive authenticated layout (supporting desktop and mobile viewports) with accessible semantic headings and keyboard navigation.
- [ ] Implement role-aware navigation menus for admins, supervisors, technicians, and experts.
- [ ] Display active customer/company context in the header alongside a clear sign-out action.
- [ ] Create routes/pages with honest, backend-driven empty states for:
  - [ ] Dashboard
  - [ ] Rigs
  - [ ] Sessions
  - [ ] Billing
  - [ ] Settings
- [ ] Enforce server-side route and API guards (do not rely solely on hidden UI links).
- [ ] Implement consistent loading, unauthorized (403), and error states across views.
- [ ] **Checkpoint:** Navigated all routes across multiple roles; unauthorized direct URL access blocked.

---

## Phase C: Customer & Device Setup (Prompt 5)

### 5. Rig Management & Secure QR Pairing
- [ ] Implement tenant-scoped `Rig` and `Device` repositories and services (`create`, `list`, `detail`, `update`, `deactivate`).
- [ ] Build backend QR pairing-token generator producing high-entropy, opaque, short-lived tokens (storing only cryptographic hashes, expiry, and rig association in DB).
- [ ] Implement atomic, idempotent `/api/devices/pair` endpoint that validates token expiry/unused status, links the device, and marks the token consumed.
- [ ] Build Web UI on `/rigs` to create rigs, view rig details/device status, and generate/refresh pairing QR codes with expiry indicators.
- [ ] Build minimal pairing screen in the React Native rig client (supporting QR scan + dev/simulator manual code fallback).
- [ ] Store returned device credentials securely on the rig client and show success only after backend confirmation.
- [ ] Write tests covering: valid pairing, expired token, reused/replayed token, cross-customer token use, duplicate requests, already-paired device, and unauthorized rig creation.
- [ ] **Checkpoint:** End-to-end rig creation in web console and successful pairing from rig client verified.

---

## Phase D: Remote Assistance & Live Video (Prompts 6–7)

### 6. Expert Availability & Session Request Workflow
- [ ] Implement `Session` repository and service enforcing state machine transitions and server-generated timestamps.
- [ ] Build `POST /api/sessions` allowing authorized technicians to request support for an accessible rig (idempotent).
- [ ] Build expert incoming-request queue endpoint scoped to authorized remote experts.
- [ ] Build atomic `POST /api/sessions/:id/join` (accept) preventing race conditions where two experts accept the same request.
- [ ] Implement pre-acceptance cancellation and explicit failure transitions.
- [ ] Build Web UI: technician "Start Assistance" trigger on rig detail, expert incoming queue, accept/reject/cancel controls, and live session status view.
- [ ] Wire rig-side client to request assistance and reflect `Requested`, `Accepted`, `Cancelled`, and `Failed` states via real-time listener or polling.
- [ ] **Checkpoint:** Two-user test completed: technician requests help, expert accepts atomically, both UIs reflect synced state.

### 7. LiveKit Room Provisioning & Audio/Video Streaming
- [ ] Add validated LiveKit server environment variables (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
- [ ] Implement server-side LiveKit service to provision/identify rooms for accepted sessions without exposing API secrets to clients.
- [ ] Generate short-lived, least-privilege LiveKit access tokens bound strictly to the authenticated user, session ID, and participant identity.
- [ ] Enforce authorization so only the assigned technician/device and accepted expert can request room tokens.
- [ ] Wire expert web session view to connect to LiveKit with camera/mic controls, permission denial handling, connection states (`connecting`, `connected`, `reconnecting`, `disconnected`), and a leave action.
- [ ] Wire rig-side React Native client to connect to LiveKit with glanceable, high-contrast status indicators and a hardware-adapter seam for future smart glasses SDKs.
- [ ] Write tests verifying token scoping, unauthorized user rejection, and idempotent room provisioning.
- [ ] **Checkpoint:** Real two-client audio/video call tested and verified (without starting billable clocks yet).

---

## Phase E: Authoritative Session Lifecycle & Pricing (Prompts 8–9)

### 8. Server-Authoritative Active Session Lifecycle & Usage Ledger
- [ ] Implement explicit server transitions into `Active`, `Paused`, `Reconnecting`, `Ended`, and `Finalized`.
- [ ] Trigger billable time **only** when both technician and expert are confirmed connected via server-validated session events.
- [ ] Implement immutable `billingSegments` / usage ledger repository (no updates/deletes on finalized entries; corrections require compensating entries).
- [ ] Build `POST /api/sessions/:id/pause` and resume endpoints excluding paused intervals from billable segments.
- [ ] Implement heartbeat/disconnect detection with a configurable reconnect grace period (demo default: 2 minutes).
- [ ] Resume existing session without double-counting if reconnected within grace; stop billable time and end session if grace expires.
- [ ] Implement idempotent `POST /api/sessions/:id/end` and finalization logic resilient to server restarts and duplicate requests.
- [ ] Build `GET /api/sessions/:id/cost` returning authoritative server-calculated elapsed billable seconds.
- [ ] Update expert web and rig clients to display server-authoritative status and elapsed timer (local tickers must resynchronize with backend state).
- [ ] Write unit/integration tests for: dual-party connection start, pause exclusion, grace-period reconnect vs. expiry, duplicate end requests, client clock skew, and restart recovery.
- [ ] **Checkpoint:** Ledger intervals verified against manual stopwatch timing and simulated network drops.

### 9. Pure Pricing Engine & Live Cost Estimates
- [ ] Build a pure, deterministic pricing engine module decoupled from Firebase, LiveKit, and Stripe.
- [ ] Make all plan rates, UTC after-hours boundaries (demo default: `18:00–05:59` UTC), and rounding rules configurable.
- [ ] Implement segment classification (`standard` vs. `emergency`) and automatic segment splitting when a session crosses a UTC after-hours boundary.
- [ ] Support mid-session rate switches triggered by an emergency flag effective at the exact server timestamp.
- [ ] Implement single-pass whole-minute ceiling rounding per rate segment at final session aggregation (preventing per-tick or double rounding; enforce 1-minute minimum).
- [ ] Perform all monetary calculations in integer minor units (cents) with explicit currency codes—no floating-point math.
- [ ] Return detailed breakdown: raw seconds, billable minutes, applied rate, minor-unit amount, rate type, and calculation explanation, clearly flagged as `estimate` vs. `finalized`.
- [ ] Wire pricing engine into `GET /api/sessions/:id/cost` and display clearly labeled live cost estimates on both expert and rig UIs.
- [ ] Write comprehensive deterministic unit tests: standard, emergency, midnight/after-hours UTC transitions, mid-session emergency flag, zero/short durations, rounding boundaries, and timezone independence.
- [ ] **Checkpoint:** Pricing engine passes all edge-case unit tests; live UI displays server-derived cost estimates.

---

## Phase F: Entitlements & Stripe Integration (Prompts 10–14)

### 10. Credit Ledger, Plan Entitlements & Overage Behavior
- [ ] Write a short decision record documenting demo credit consumption policy (e.g., standard vs. emergency credit valuation, expiry ordering).
- [ ] Implement subscription entitlement state model and `creditLedger` append-only repository (supporting grants, consumption, expiry, and adjustments).
- [ ] Support subscription-included monthly credits (with billing-period reset) and prepaid credit grants (with configurable expiry, demo default: 90 days).
- [ ] Implement atomic, transactional credit allocation service preventing race conditions/double-spending across concurrent sessions.
- [ ] Enforce session start eligibility: customer must have an active subscription **OR** positive eligible prepaid credit balance.
- [ ] Enforce non-interruption rule: if credits reach zero mid-session, keep session active and record excess usage as `overage`.
- [ ] Build `GET /api/billing/summary` returning active entitlement status, remaining credits, and pending overage.
- [ ] Wire Customer Billing UI to display real credit balances and append-only ledger history.
- [ ] Write concurrency and edge-case tests: grant/consume, expired credits, monthly reset, standard vs. emergency allocation, concurrent session deduction, zero-balance session block, mid-session exhaustion overage, and duplicate finalization idempotency.
- [ ] **Checkpoint:** Concurrent credit consumption tests pass; mid-session credit exhaustion continues call and records overage.

### 11. Stripe Account Capability Verification & Integration Design
- [ ] Inspect Stripe test-mode account configuration (country/business settings, Checkout, Billing, Meters, Credit Grants, Invoicing, Webhooks).
- [ ] Produce `docs/stripe-capability-matrix.md` documenting verified vs. unverified/unavailable Stripe features in the target account.
- [ ] Produce `docs/decisions/stripe-billing-implementation.md` defining:
  - [ ] Primary native Stripe path (for verified features).
  - [ ] Application-ledger fallback path (for any unverified meter/credit features, without faking native behavior).
  - [ ] Exact monthly minimum floor calculation ($\max(\text{Monthly Minimum}, \text{Net Usage Charges})$) preventing double charging.
  - [ ] Worked numerical examples mapping minutes, credits, overages, and minimums to invoice line items.
- [ ] **Checkpoint:** Mandatory review of capability matrix and billing math before writing Stripe integration code.

### 12. Stripe Customer, Checkout & Subscription Synchronization
- [ ] Initialize official Stripe SDK on the server using validated `STRIPE_SECRET_KEY`.
- [ ] Implement customer mapping: create/retrieve Stripe Customer ID on customer onboarding and persist to `customers` collection.
- [ ] Configure server-side plan catalog (`Starter` $299, `Professional` $999, `Enterprise` $2,499) mapped to Stripe Price IDs (never trust client-supplied price IDs).
- [ ] Implement authenticated `POST /api/billing/checkout` creating Stripe Checkout sessions with validated success/cancel URLs and internal customer metadata.
- [ ] Build `POST /api/stripe/webhook` verifying `Stripe-Signature` against the raw request body.
- [ ] Persist processed event IDs in `stripeEvents` collection to guarantee webhook idempotency.
- [ ] Handle `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted` to activate/update entitlements (never activate via success-URL redirect alone).
- [ ] Wire Billing UI plan selection to Checkout and display synchronized subscription status and billing period.
- [ ] Write tests for Checkout creation, valid/invalid webhook signatures, duplicate webhook delivery, subscription updates, and cross-tenant isolation.
- [ ] **Checkpoint:** Test-mode subscription purchase completed; Stripe Dashboard and app entitlement state match.

### 13. Prepaid Credit Pack Purchase & Grant Fulfillment
- [ ] Configure server-side prepaid pack catalog (`Basic` 100 mins / $135, `Operations` 500 mins / $600, `Enterprise` 1,500 mins / $1,500) mapped to Stripe Price IDs.
- [ ] Implement authenticated `POST /api/billing/credits` to create one-time Stripe Checkout sessions for selected packs.
- [ ] Extend webhook fulfillment to create exactly one application credit grant (and Stripe Credit Grant if verified in Phase 11) upon verified `checkout.session.completed` payment.
- [ ] Store Stripe Checkout/PaymentIntent reference on the ledger grant and enforce idempotency against duplicate/out-of-order webhooks.
- [ ] Ensure unpaid/expired/failed Checkout sessions grant zero credits.
- [ ] Wire Billing UI to purchase credit packs, display backend-verified confirmation states, and list purchase history.
- [ ] Write tests for pack fulfillment, duplicate webhook idempotency, failed payments, and subsequent session credit consumption.
- [ ] **Checkpoint:** Purchased test-mode credit pack, verified ledger grant, and consumed credits in a test session.

### 14. Finalized Usage Submission & Stripe Invoicing Integration
- [ ] Implement small, testable billing provider adapter matching the verified Phase 11 design.
- [ ] Trigger usage submission only after session finalization and ledger immutability.
- [ ] Submit finalized standard (`standard_expert_minute`) and emergency (`emergency_expert_minute`) usage to Stripe using stable idempotency keys tied to internal segment/session IDs.
- [ ] Persist submission status, Stripe event/record references, retry counts, and error logs; implement exponential backoff retries for transient failures.
- [ ] Enforce monthly minimum floor ($\max(\text{Monthly Minimum}, \text{Net Usage Charges})$) and credit/overage reconciliation without double charging.
- [ ] Handle `invoice.created`, `invoice.finalized`, `invoice.paid`, and `invoice.payment_failed` webhooks.
- [ ] Implement `GET /api/billing/invoices` and wire Billing UI to display invoice status, period, totals, credit deductions, overages, and session-level breakdown report.
- [ ] Write tests for usage submission, duplicate prevention, transient retry backoff, permanent rejection handling, monthly minimum floor, overage invoicing, and invoice webhook updates.
- [ ] **Checkpoint:** Completed session usage submitted to Stripe; generated invoice paid via test card and reconciled line-by-line.

---

## Phase G: Emergency Controls & End-to-End Wiring (Prompts 15–16)

### 15. Customer-Configurable Emergency Authorization & Audit Trail
- [ ] Implement customer-scoped emergency authorization policy model (configurable allowed roles + optional supervisor approval mode, with clearly labeled demo defaults).
- [ ] Build Customer Billing Admin UI in `/settings` to configure which roles (`technician`, `remote_expert`, `rig_supervisor`) can authorize emergency pricing.
- [ ] Implement `POST /api/sessions/:id/emergency` with strict server-side role/policy validation (and approval workflow if configured).
- [ ] Record immutable audit log entries for every emergency activation (and rejected unauthorized attempt) capturing: `customerId`, `sessionId`, actor `userId` & `role`, server `timestamp`, `reason`, `previousRate`, `newRate`, and `policyVersion`.
- [ ] Split active billing segment at exact server authorization timestamp so subsequent minutes bill at the emergency rate.
- [ ] Verify automatic UTC after-hours emergency pricing remains active regardless of customer role policy.
- [ ] Display emergency badge, active rate, and authorizing actor in expert and rig session UIs.
- [ ] Write tests for allowed roles, disallowed roles, policy updates, mid-session rate splits, automatic after-hours override, and duplicate emergency flags.
- [ ] **Checkpoint:** Verified authorized vs. unauthorized emergency triggers and confirmed segmented invoice accuracy.

### 16. End-to-End UI Wiring & User Journey Verification
- [ ] Audit all routes (`/dashboard`, `/rigs`, `/sessions`, `/billing`, `/settings`) and remove any remaining placeholder pages or dead buttons.
- [ ] Ensure every interactive action has proper loading, disabled, error, and backend-confirmed success states.
- [ ] Eliminate any hard-coded or mock financial/session figures from production/demo paths.
- [ ] Add contextual navigation links across related entities (Rig $\rightarrow$ Sessions $\rightarrow$ Billing Breakdown $\rightarrow$ Invoice).
- [ ] Verify accessibility (contrast, labels, focus states) and responsive behavior across desktop web, mobile web, and rig client.
- [ ] Write automated end-to-end integration tests covering all five core user journeys (Onboarding, Rig Pairing, Remote Assistance, Credit Exhaustion/Billing, Emergency Pricing).
- [ ] **Checkpoint:** Unassisted walkthrough of all five user journeys completed cleanly via normal UI entry points.

---

## Phase H: Hardening & Hackathon Acceptance Demo (Prompts 17–18)

### 17. Reliability, Concurrency, Security & Operational Hardening
- [ ] Audit all API routes and Firestore queries for strict `customerId` tenant isolation and RBAC enforcement.
- [ ] Verify Firebase token expiration handling, QR token entropy/one-time consumption, and LiveKit token short TTLs.
- [ ] Stress-test concurrency on session state transitions, duplicate end calls, credit ledger mutations, and Stripe webhook replays.
- [ ] Verify zero secrets leak into logs, error responses, or client JavaScript bundles.
- [ ] Add rate limiting / abuse protection to auth-sensitive, pairing, and session-creation endpoints.
- [ ] Configure required Firestore composite indexes and verify query performance.
- [ ] Create `docs/security-review.md` documenting verified controls and remaining pre-production gaps (explicitly disclaiming offshore hardware certification).
- [ ] Create `docs/operational-runbook.md` covering startup, env vars, testing, session/ledger inspection, safe Stripe retry procedures, webhook troubleshooting, and credential rotation.
- [ ] **Checkpoint:** Security review and runbook complete; concurrency and failure-mode tests pass.

### 18. Full Acceptance Demo & Final Proof
- [ ] Create an idempotent seed script for non-financial demo entities only (sample offshore contractor in Nairobi, rig `RIG-NAIROBI-001`, technician, and Chennai remote expert—never seed fake paid subscriptions or invoices).
- [ ] Document manual Stripe test-mode product/price setup steps in `README.md`.
- [ ] Execute full end-to-end acceptance run using real integrated flows and Stripe test mode:
  - [ ] Subscribe to Professional plan via Stripe Checkout + test card; verify webhook activation.
  - [ ] Create rig, generate QR code, and pair rig-side client.
  - [ ] Technician requests assistance; Chennai expert accepts; establish live audio/video via LiveKit.
  - [ ] Confirm timer starts only when expert joins and live cost estimate updates from server.
  - [ ] Trigger authorized emergency flag mid-session; verify rate transition and separate segment.
  - [ ] Exhaust remaining credits mid-session; verify call continues uninterrupted and overage accrues.
  - [ ] End session, finalize ledger, submit usage to Stripe, and generate invoice with session breakdown.
  - [ ] Pay invoice with Stripe test card and verify `invoice.paid` webhook updates dashboard.
- [ ] Archive non-sensitive acceptance test report verifying independent arithmetic reconciliation from raw usage segments to Stripe invoice totals.
- [ ] Run full test suite, linter, and type-checker one final time.
- [ ] Add a 5–7 minute judge-facing demo script and troubleshooting guide to `README.md`.
- [ ] **Checkpoint:** Feature freeze; demo rehearsed end-to-end and ready for presentation.