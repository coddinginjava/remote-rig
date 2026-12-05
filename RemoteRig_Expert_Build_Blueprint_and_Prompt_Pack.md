# RemoteRig Expert --- Build Blueprint and Code-Generation Prompt Pack

**Based on:** `RemoteRig_Expert_Developer_Specification.md`
(Specification v1.0)\
**Purpose:** A step-by-step implementation plan and a sequenced set of
prompts for a code-generation LLM such as Cursor, Claude Code, or
another repository-aware coding agent.\
**Planning principle:** Build a small, working vertical slice at every
stage. Each prompt must inspect the existing repository, implement only
the next increment, connect it to the running application, run tests,
and leave the repository in a working state.

------------------------------------------------------------------------

## 1. How to use this document

1.  Put `RemoteRig_Expert_Developer_Specification.md` and this blueprint
    in the project workspace.
2.  Open the repository in your code-generation LLM.
3.  Give it the **Global Implementation Contract** below once, as
    project-level instructions if supported.
4.  Run the numbered implementation prompts **in order**, one at a time.
5.  Do not skip a prompt because its code appears easy to generate. The
    prompts deliberately establish contracts before adding dependent
    functionality.
6.  After each prompt, review the changed files, run the stated
    commands, and verify the acceptance criteria before proceeding.
7.  If a prompt discovers a genuine blocker, have the coding LLM stop
    and explain the blocker. Do not let it invent credentials, provider
    capabilities, or undocumented product behavior.
8.  Keep a working commit or checkpoint after every completed prompt.

The prompts are intentionally written as implementation instructions.
They should be pasted into the coding LLM as separate tasks, not all at
once.

### Source fidelity and status labels

This plan follows the supplied product specification. It does not
silently turn proposed values into confirmed business decisions.

-   **Specified / selected:** remote oil-rig support; international
    contractor pays the Indian engineering service provider; hybrid
    emergency pricing; fixed UTC after-hours window;
    customer-configurable emergency permissions; native glasses app as
    primary rig client; QR pairing; active subscription or positive
    prepaid balance to start a session; never terminate a live session
    when credits reach zero.
-   **Proposed defaults in the source spec:** React Native, Next.js,
    Node.js/TypeScript, Firebase/Firestore/Auth, LiveKit, two-minute
    reconnect grace, example prices and plans, 90-day prepaid credit
    expiry, sample UTC hours. Keep these configurable and label them as
    demo defaults.
-   **Must be verified before relying on it:** exact smart-glasses model
    and OS; actual Stripe account access to Billing meters and credit
    grants; Stripe's supported credit/meter semantics; final
    minimum-commitment and credit-consumption rules; production tax,
    legal, safety and operational requirements.

Where the specification leaves a choice open, the implementation prompts
require an explicit configuration seam or a documented decision. They
must not invent a production policy.

------------------------------------------------------------------------

## 2. Product outcome and MVP boundary

### Product outcome

An international oil-rig contractor can subscribe to RemoteRig Expert,
register a rig and pair a device. A rig technician can request remote
assistance, an Indian expert can accept and join a live audio/video
session, and the platform can calculate auditable charges for standard
and emergency expert-connected time. The customer can see credits,
overages, usage and invoices. Stripe handles the supported payment and
billing operations.

### MVP end-to-end proof

The minimum successful demonstration is:

1.  A customer signs up and is assigned to an isolated customer account.
2.  The customer completes Stripe Checkout in test mode for a
    subscription.
3.  A customer admin creates a rig and generates a short-lived QR
    pairing code.
4.  A rig-side client pairs to that rig.
5.  A technician requests help; an expert accepts.
6.  Both sides join a LiveKit room and can exchange live audio/video.
7.  The server records the session lifecycle and authoritative connected
    time.
8.  The billing engine calculates standard/emergency segments and
    estimated cost.
9.  The platform applies available eligible credits and records any
    overage without interrupting the live session.
10. Finalized usage is submitted to Stripe using the supported
    integration chosen after account verification.
11. The customer can view the session breakdown and Stripe
    invoice/payment state.
12. Verified Stripe webhooks update the application.

### Explicitly out of MVP

Do not build these unless the core flow is complete:

-   AI troubleshooting or fault detection.
-   Machine telemetry or predictive maintenance.
-   Spare-parts ordering.
-   Expert marketplace or multi-provider payouts.
-   Full fleet management.
-   Physical-device-specific integrations before the actual hardware is
    selected.
-   Video recording or long-term media storage by default.
-   Production-grade offshore safety certification or operational
    control systems.

------------------------------------------------------------------------

## 3. Architecture and implementation strategy

### Recommended architecture

Use a modular monolith initially. The project has multiple clients and
integrations, but a microservice architecture would add deployment and
consistency complexity without helping the hackathon MVP.

-   **Web application:** Next.js + TypeScript. Customer console and
    expert console can share one application with role-protected routes.
-   **Rig-side client:** React Native + TypeScript. Start with a
    phone/simulator-compatible client and a hardware abstraction layer.
    Do not claim hardware compatibility until the target glasses SDK is
    known.
-   **Backend:** Node.js + TypeScript API. Keep business rules on the
    server.
-   **Authentication:** Firebase Auth.
-   **Database:** Firestore, accessed only through server-side
    repositories for privileged data.
-   **Video/audio:** LiveKit. Backend creates short-lived room tokens;
    clients connect directly to LiveKit.
-   **Payments and billing:** Stripe test mode first. Integrate only
    capabilities confirmed in the account.
-   **Hosting:** Firebase Hosting or another suitable Next.js host;
    Cloud Run for the API if needed. Choose one deployment path and
    document it.

### Important boundary: source of truth

  -----------------------------------------------------------------------
  Concern                             Source of truth
  ----------------------------------- -----------------------------------
  User identity                       Firebase Auth

  Customer/tenant membership and      Application database
  roles                               

  Rig/device assignment               Application database

  Session state and authoritative     Backend + application database
  timestamps                          

  Detailed connected-time segments    Immutable application usage ledger

  Live estimated cost                 Application billing engine

  Payment, subscription and invoice   Stripe, synchronized by verified
  status                              webhooks

  Detailed credit allocation and      Application credit ledger,
  consumption                         reconciled with Stripe where
                                      supported

  Video transport                     LiveKit
  -----------------------------------------------------------------------

Do not use client clocks to determine billable time. Do not use Stripe
meter aggregation as a real-time timer. Do not let the browser or
glasses client write financial totals.

### Suggested repository layout

Adapt to an existing repository rather than replacing it. If starting
fresh, use a monorepo structure similar to:

``` text
remoterig-expert/
  apps/
    web/                    # Next.js customer + expert consoles
    rig-client/             # React Native rig-side client
    api/                    # Node.js TypeScript backend
  packages/
    domain/                 # Shared types, schemas, state machine
    billing/                # Pure pricing/credit calculation logic
    config/                 # Shared validated configuration
  infra/
    firebase/               # Firestore rules/indexes/emulator config
    stripe/                 # Stripe product/meter setup notes or scripts
  docs/
    architecture.md
    decisions/
    runbooks/
  .env.example
  README.md
```

The exact layout is not mandatory. Consistent module boundaries and a
single documented way to run the whole system are mandatory.

------------------------------------------------------------------------

## 4. Global Implementation Contract

Paste this instruction into the coding LLM before Prompt 0. It applies
to every later prompt.

``` text
You are implementing RemoteRig Expert using the repository's existing code and the authoritative product specification file `RemoteRig_Expert_Developer_Specification.md` plus the sequenced prompts in `RemoteRig_Expert_Build_Blueprint_and_Prompt_Pack.md`.

NON-NEGOTIABLE WORKING RULES

1. Inspect before changing:
   - Read the relevant specification sections and inspect the repository structure, package scripts, existing code, tests, and environment configuration.
   - Do not overwrite or restructure working code without a clear reason.
   - Identify assumptions and conflicts before implementation.

2. Work incrementally:
   - Implement only the scope of the current prompt.
   - Do not anticipate later prompts by adding disconnected abstractions, placeholder services, unused components, fake endpoints, or speculative integrations.
   - Every new module must be called by an existing application path or be directly exercised by a test in this increment.
   - Do not leave TODO-only implementations or dead code.

3. Preserve a runnable system:
   - Keep existing working flows working.
   - Add or update tests with every behavior change.
   - Run formatting, lint, type-check, unit tests, and relevant integration tests.
   - Fix failures caused by your changes before finishing.
   - If a check cannot run, state why and give the exact command needed.

4. Use safe engineering practices:
   - TypeScript strict mode where practical.
   - Runtime validation at API boundaries.
   - Server-side authorization for every protected operation.
   - Tenant isolation on every customer-owned resource.
   - Secrets only in server environment variables or secret management; never expose them to clients.
   - Validate webhook signatures.
   - Use idempotency for state-changing requests and financial events.
   - Use server timestamps for sessions and billing.
   - Store monetary values as integer minor units and include an ISO currency code.
   - Keep an append-only audit/usage trail for financial events.
   - Never trust a client-supplied amount, rate, role, tenant ID, timestamp, or billing duration.

5. Do not fake third-party behavior:
   - Use official SDKs and documented APIs.
   - Do not invent Stripe event types, meter payloads, credit grant behavior, LiveKit APIs, or Firebase APIs.
   - If account-specific Stripe capabilities are uncertain, create a provider boundary and a clearly marked local development adapter. Do not claim that a simulated adapter is a real Stripe integration.
   - Never silently fall back from a real payment or billing operation to a fake success.
   - Use Stripe test mode and test credentials for development.

6. Configuration:
   - Validate required environment variables at startup.
   - Provide `.env.example` with names and safe example placeholders only.
   - Never commit real secrets.
   - Keep demo pricing, UTC after-hours boundaries, reconnect grace, and credit expiry configurable.
   - Clearly label illustrative prices and operational defaults.

7. API and data design:
   - Validate inputs and outputs with the project's chosen schema library.
   - Return consistent, non-sensitive error responses.
   - Enforce authorization in the backend, not just by hiding UI.
   - Use transactions or equivalent concurrency controls for pairing, session transitions, and credit ledger mutations.
   - Make retryable operations safe to repeat.

8. User experience:
   - Include loading, empty, success, and error states for every implemented user flow.
   - Avoid showing a successful payment, pairing, or session until the backend confirms it.
   - Make billing estimates clearly distinguishable from finalized charges.

9. Documentation:
   - Update README setup/run instructions when setup changes.
   - Document new environment variables, API routes, data structures, and decisions.
   - Add a short decision record for any choice the product specification leaves open.

10. Completion report:
   - Summarize files changed and behavior implemented.
   - List commands run and their results.
   - List tests added.
   - State any remaining limitations or decisions.
   - Confirm that all new code is integrated into an existing user flow or test.
   - Do not claim completion if acceptance criteria are not met.
```

------------------------------------------------------------------------

## 5. Build blueprint: phases and dependency order

The project is built in eight phases. Each phase ends with a runnable,
verifiable result.

  -----------------------------------------------------------------------
  Phase                   Outcome                 Depends on
  ----------------------- ----------------------- -----------------------
  A. Foundation           Repository runs, config None
                          validated, shared       
                          contracts tested        

  B. Identity and tenancy Users, customer         A
                          accounts, roles and     
                          isolation               

  C. Customer and device  Rig management and      B
  setup                   secure QR pairing       

  D. Remote assistance    Expert workflow and     B, C
                          real LiveKit session    

  E. Session and billing  Server-authoritative    A, B, D
  domain                  state machine and       
                          pricing ledger          

  F. Entitlements and     Subscription            B, E
  Stripe                  eligibility, credits,   
                          Checkout, metered usage 
                          and invoices            

  G. Integrated product   Customer/expert/rig     C, D, E, F
                          clients wired to all    
                          backend flows           

  H. Hardening and demo   Reliability, security,  A--G
                          end-to-end proof and    
                          demo readiness          
  -----------------------------------------------------------------------

### Dependency rules

-   Establish domain types before building clients against them.
-   Establish authentication and tenant scoping before creating
    customer-owned resources.
-   Build the rig and QR flow before attempting the real glasses
    journey.
-   Build LiveKit connectivity before adding billable session time.
-   Build and test pure billing calculations before connecting Stripe
    meters.
-   Establish the immutable usage ledger before submitting financial
    usage externally.
-   Verify Stripe account capabilities before selecting the final
    credit/meter implementation.
-   Build the end-to-end journey only after each underlying vertical
    slice works.
-   Finish by wiring all existing components together; do not create a
    parallel demo-only path.

------------------------------------------------------------------------

# 6. Sequenced code-generation prompts

Run each prompt separately and in order. Each prompt is deliberately
bounded to one coherent increment.

------------------------------------------------------------------------

## Prompt 0 --- Repository reconnaissance and implementation plan

**Goal:** Understand the current repository and prepare it for safe
incremental implementation without changing product behavior.

``` text
We are beginning implementation of RemoteRig Expert. Read the full `RemoteRig_Expert_Developer_Specification.md` and this build blueprint. Then inspect the entire repository at a high level: directories, package manifests, scripts, environment files, existing application entry points, tests, and current Git status.

Do not implement product features in this task.

Tasks:
1. Report the existing stack and whether this is a new or partially built repository.
2. Identify existing working flows and code that must be preserved.
3. Identify missing foundations needed for the next prompt.
4. Recommend the smallest repository structure that fits the current code. Do not force the suggested monorepo if the current repository has a sound structure.
5. Identify package manager, runtime versions, formatting/lint/type-check/test commands.
6. Identify any existing Firebase, Stripe, LiveKit or authentication setup without exposing secret values.
7. List required environment variable NAMES only. Do not print secret values.
8. Identify conflicts, unknowns and source-spec decisions that must remain configurable.
9. Produce `docs/implementation-status.md` with:
   - current state,
   - proposed architecture,
   - repository map,
   - commands,
   - environment variable names,
   - risks and unresolved decisions,
   - ordered implementation checklist matching this prompt pack.
10. If no documentation directory exists, create it.

Do not add mock APIs, placeholder integrations, unused dependencies or speculative application code.

Acceptance criteria:
- The repository still runs exactly as it did before.
- No existing files are destructively replaced.
- The status document accurately describes the inspected repository.
- All claims about existing integrations are supported by actual code/configuration.
- Report the exact commands used to inspect and validate the repository.
```

**Checkpoint:** Review the repository map and implementation status.
Commit the documentation before proceeding.

------------------------------------------------------------------------

## Prompt 1 --- Minimal project foundation and validated configuration

**Goal:** Establish a clean, repeatable local development baseline.

``` text
Continue from the repository reconnaissance. Implement only the minimal project foundation needed for RemoteRig Expert.

Tasks:
1. Preserve the repository's existing framework and package manager unless there is a concrete blocker.
2. Enable strict TypeScript settings where compatible with the current code.
3. Add a consistent formatter and lint configuration only if not already present.
4. Add runtime environment validation using one schema-based approach.
5. Create or update `.env.example` with variable names, descriptions and safe placeholders. Never add real secrets.
6. Separate public client configuration from server-only secrets.
7. Add a minimal health endpoint or equivalent application health check.
8. Add a small shared configuration module consumed by the running application.
9. Add a minimal test proving valid configuration loads and invalid required configuration fails clearly.
10. Update README with exact install, configure, run, lint, type-check and test commands.

Do not add Firebase, Stripe or LiveKit business functionality yet. Do not create unused service wrappers.

Acceptance criteria:
- A new developer can follow README and start the application.
- Missing required environment values produce a clear startup/configuration error.
- Server secrets cannot be imported into browser bundles.
- Health check works.
- Formatting, lint, type-check and tests pass.
- The application still has a real entry point and no dead scaffolding.
```

**Checkpoint:** Clone into a clean working directory or use a clean
environment file and prove setup works.

------------------------------------------------------------------------

## Prompt 2 --- Shared domain contracts and API conventions

**Goal:** Define stable, validated contracts before implementing
dependent features.

``` text
Build the smallest shared domain-contract layer needed for the next increments. Read the product specification and inspect the current code before choosing locations or libraries.

Implement:
1. Shared identifiers and types for Customer, User, Role, Rig, Device, Session, BillingSegment and Currency.
2. Runtime schemas for API input/output at the boundaries. Reuse the existing validation library if one exists; otherwise choose one and explain why.
3. Standard API response and error shapes.
4. Enumerations for session status and rate type.
5. A documented session state-transition table based on the specification:
   Requested -> Accepted -> Connecting -> Active -> Paused/Reconnecting -> Ended -> Finalized -> Invoiced, with valid failure/cancellation paths.
6. A small pure function that checks whether a requested session-state transition is valid.
7. Unit tests for valid and invalid transitions and schema validation.
8. Export these contracts from one shared module and use them in at least one existing API route or application path so this is integrated, not orphaned.

Rules:
- Do not implement session persistence or billing yet.
- Do not put Stripe SDK types into the domain model.
- Do not expose database-specific types to clients.
- Use integer minor units for monetary amounts and explicit ISO currency codes.
- Do not trust client-provided tenant IDs, roles or timestamps.

Acceptance criteria:
- Shared contracts compile and are imported by a real route or consumer.
- Invalid transitions are rejected.
- Tests cover each transition category.
- No duplicated competing definitions are introduced.
- Type-check and tests pass.
```

**Checkpoint:** Review domain names and state machine against the
specification.

------------------------------------------------------------------------

## Prompt 3 --- Firebase authentication and customer tenancy

**Goal:** Establish identity, customer membership and server-enforced
tenant isolation.

``` text
Implement Firebase Authentication integration and customer tenancy. Follow the existing configuration conventions and use the official Firebase Admin SDK on the server and the appropriate client SDK only where needed.

Tasks:
1. Configure Firebase Admin initialization on the server using validated environment variables.
2. Configure client authentication in the web app.
3. Add a server authentication middleware/helper that verifies Firebase ID tokens.
4. Create the minimum database repositories and collections for customers and users.
5. Implement customer membership lookup from the authenticated identity. A client must never choose an arbitrary customerId to gain access.
6. Implement the initial roles: technician, remote_expert, rig_supervisor, customer_billing_admin and platform_admin.
7. Add reusable authorization checks for authenticated user, customer membership, role and permission.
8. Create a minimal sign-in/sign-out UI and a protected page that displays the authenticated user's customer and role.
9. Add emulator-based tests or the closest reliable automated tests for authentication and authorization.
10. Add Firestore rules that deny direct client access to privileged billing/session records unless explicitly required. Prefer server-side access for sensitive data.
11. Document how to configure Firebase project IDs, service credentials and local emulators.

Do not implement rig management, Stripe or LiveKit yet.

Security requirements:
- Verify tokens server-side.
- Derive tenant membership from trusted records.
- Fail closed if membership or role cannot be resolved.
- Do not accept role or customerId claims from an untrusted request body.
- Avoid logging tokens or sensitive credentials.

Acceptance criteria:
- An authenticated user can access only their authorized customer context.
- Unauthenticated requests receive a consistent 401 response.
- A user from customer A cannot read customer B data by changing an ID.
- Role checks are reusable and tested.
- Sign-in and sign-out are wired to the protected page.
- No sensitive data is exposed through client Firestore access.
```

**Checkpoint:** Test two separate customer accounts and prove
cross-tenant access is denied.

------------------------------------------------------------------------

## Prompt 4 --- Customer console shell and role-aware navigation

**Goal:** Create the real application shell that later features will
plug into.

``` text
Build the initial RemoteRig Expert web application shell using the existing Next.js application and authentication/tenancy implementation.

Implement:
1. A responsive authenticated layout.
2. Role-aware navigation for customer admin, supervisor, technician and expert.
3. A customer context header showing the authenticated user's company.
4. Pages/routes for Dashboard, Rigs, Sessions, Billing and Settings.
5. Each page should show a useful, honest empty state. Do not invent data or show fake success.
6. Protect pages and API calls server-side; hiding navigation is not authorization.
7. Add a clear sign-out action.
8. Add loading, unauthorized and error states.
9. Add basic accessibility: semantic headings, keyboard-accessible navigation and form labels.
10. Wire the shell to the authentication and customer membership modules from the previous prompt.

Do not add mock charts, dummy sessions, fake billing data or disconnected UI components.

Acceptance criteria:
- Sign-in leads to the authenticated dashboard.
- Navigation changes according to role.
- Direct URL access to an unauthorized page is blocked.
- All pages load real empty states from the current backend contracts.
- The layout works on desktop and mobile widths.
- The existing sign-in and tenancy tests remain green.
```

**Checkpoint:** Navigate through every route as at least two roles.

------------------------------------------------------------------------

## Prompt 5 --- Rig management and secure QR pairing

**Goal:** Create a real rig and securely associate a rig-side device.

``` text
Implement rig management and QR-based device pairing, integrating the customer console, backend, database and shared domain contracts.

Backend:
1. Add a Rig repository and service scoped to the authenticated customer.
2. Implement create, list, detail, update and deactivate operations as needed for the MVP.
3. Validate all request payloads.
4. Implement QR pairing-code creation. The QR code must contain only an opaque, high-entropy, short-lived pairing token or pairing URL, not customer secrets or permanent credentials.
5. Store only a hash of the pairing token, plus expiry, rig association, status and creation metadata.
6. Implement an atomic pairing operation that validates the token, checks expiry and unused status, associates the device and marks the token consumed.
7. Make pairing idempotent and prevent one code from pairing multiple devices.
8. Enforce customer and role authorization.

Web UI:
1. Wire the Rigs page to real create/list/detail endpoints.
2. Add a create-rig form.
3. Add a rig detail page with device status.
4. Add a generate/refresh QR action and show the QR only after backend confirmation.
5. Show expiry and paired/unpaired status.
6. Add useful loading and error states.

Rig-side client:
1. Add a minimal pairing screen capable of scanning a QR code or accepting a development camera/scanner substitute.
2. Submit the token to the backend.
3. Store only the returned device identity/credential using an appropriate secure storage mechanism.
4. Show success only after the backend confirms pairing.

Testing:
- Valid pairing.
- Expired token.
- Reused token.
- Wrong customer.
- Duplicate request.
- Device already paired.
- Unauthorized rig creation.

Do not implement video or session billing yet.

Acceptance criteria:
- Customer admin creates a rig in the web console.
- QR is generated by the backend and displayed in the UI.
- Rig-side client scans and pairs successfully.
- The rig detail page reflects the paired device.
- Expired and reused QR codes fail safely.
- All new routes are connected to UI or tests; no orphan code.
```

**Checkpoint:** Complete a pairing from the customer web console to the
rig-side client.

------------------------------------------------------------------------

## Prompt 6 --- Expert availability and session request workflow (without billable timing)

**Goal:** Make the technician-to-expert request lifecycle work before
adding video and money.

``` text
Implement the remote assistance request and acceptance workflow using the existing authenticated users, customer tenancy, rigs, devices and domain state machine.

Backend:
1. Add Session repository and service.
2. Allow an authorized technician to create a session request for a rig they can access.
3. Allow authorized remote experts in the same service-provider/customer assignment context to list eligible incoming requests.
4. Allow one expert to accept a request atomically. Prevent two experts from accepting the same request.
5. Support cancellation before acceptance and explicit failure states.
6. Record server-generated lifecycle timestamps.
7. Enforce tenant membership and role permissions.
8. Make create, accept and cancel operations idempotent where retries are possible.
9. Add API routes with validated inputs and consistent errors.

Web UI:
1. Add a technician-facing Start Assistance action on an authorized rig.
2. Add an expert incoming-request queue.
3. Add accept and reject/cancel actions as appropriate.
4. Add a session detail/status view.
5. Subscribe to real backend state changes using the existing real-time approach, or use a documented polling strategy if that is not yet configured.

Rig client:
1. Wire the Start Assistance action to the session request API.
2. Display request pending, accepted, cancelled and failed states.

Do not create billable timestamps, cost calculations or Stripe events in this prompt. The session is a workflow record only.

Acceptance criteria:
- Technician can request assistance for an authorized rig.
- Expert sees the request and accepts it.
- Duplicate accept attempts cannot create two accepted experts.
- Unauthorized users cannot see or accept requests.
- State transitions are validated by the shared domain state machine.
- Web and rig client display the same server state.
```

**Checkpoint:** Demonstrate a request and acceptance with two separate
authenticated users.

------------------------------------------------------------------------

## Prompt 7 --- LiveKit room provisioning and real audio/video

**Goal:** Connect the accepted session to a real video/audio room.

``` text
Integrate LiveKit into the accepted-session workflow. Use the official LiveKit SDK and current documented APIs. Inspect the installed SDK version before coding.

Backend:
1. Add validated LiveKit server configuration.
2. Create a LiveKit service that provisions or identifies a room for an accepted session.
3. Generate short-lived, least-privilege participant tokens on the server.
4. Bind each token to the authenticated user, session and allowed participant identity.
5. Ensure only the assigned technician/device and accepted expert can join.
6. Never expose LiveKit API secrets to web or mobile clients.
7. Record room provisioning status and relevant room identifiers without storing secret tokens.
8. Handle repeated join-token requests safely.

Clients:
1. Wire the expert session page to join the LiveKit room.
2. Wire the rig-side client to join the same room.
3. Support microphone and camera permissions with clear denial states.
4. Show connecting, connected, reconnecting and disconnected status.
5. Add mute/unmute and camera controls where supported.
6. Add a visible leave-session action.
7. Keep the interface simple and usable on a phone simulator while preserving a hardware-adapter seam for future glasses support.

Tests:
- Only assigned participants can obtain tokens.
- Wrong session/user is rejected.
- Expired/invalid token behavior is handled.
- Room provisioning retry does not create inconsistent sessions.

Do not start billable time in this prompt. A connected video room is not yet a billable session.

Acceptance criteria:
- Technician and expert can exchange live video and audio in one session.
- Unauthorized third user cannot join.
- Both clients show connection status.
- Leaving the room does not silently finalize or charge the session.
- All LiveKit operations are integrated into the accepted session UI.
```

**Checkpoint:** Run a real two-client video/audio test before
proceeding.

------------------------------------------------------------------------

## Prompt 8 --- Server-authoritative active session lifecycle and usage ledger

**Goal:** Establish the authoritative connected-time record before
calculating money.

``` text
Implement the billable session lifecycle and immutable usage ledger. This is a critical financial correctness increment.

First read the specification's connected-time rules and identify the proposed values that remain configurable.

Backend:
1. Define explicit server-side transitions for accepted, connecting, active, paused, reconnecting, ended and finalized.
2. Start billable time only when the expert and technician are both confirmed connected according to a server-validated session event. Do not trust a client timer.
3. Record immutable lifecycle events with server timestamps and actor identity.
4. Create usage segments for billable intervals. Each segment must have a start, end, status and session reference.
5. Implement explicit pause/resume behavior.
6. Implement disconnect detection and the configurable reconnect grace period. Use the two-minute value only as a demo default.
7. If reconnect succeeds within grace, resume the same session without double-counting time.
8. If grace expires, stop billable time and move the session to the appropriate ended/recovery state.
9. Make end/finalize operations idempotent.
10. Ensure server restarts or client reconnects recover from persisted state.
11. Add a usage ledger repository. Do not allow update/delete of finalized ledger entries; corrections must be compensating entries with an audit reference.
12. Add a session cost/timing endpoint that reports elapsed billable seconds from server data.

Clients:
1. Wire expert and rig interfaces to show authoritative session status and elapsed billable time.
2. Remove any client-side timer as a source of truth. A local timer may animate between server refreshes but must resynchronize with backend state.
3. Show paused/reconnecting states clearly.

Testing:
- Session starts only after required participants connect.
- Paused time is excluded.
- Reconnect within grace does not double count.
- Grace expiry stops time.
- Duplicate end requests do not duplicate ledger entries.
- Client clock skew does not affect results.
- Restart/recovery does not lose or duplicate intervals.

Do not calculate prices or send Stripe usage in this prompt.

Acceptance criteria:
- The ledger can reconstruct all billable intervals.
- Server timestamps are authoritative.
- Both clients show server-sourced session status and elapsed time.
- All edge cases above are covered by automated tests.
```

**Checkpoint:** Compare the ledger to a manually timed session and test
a network interruption.

------------------------------------------------------------------------

## Prompt 9 --- Pure pricing engine and live cost estimates

**Goal:** Implement deterministic pricing independently from external
payment providers.

``` text
Implement the RemoteRig pricing engine as a pure, deterministic module and wire it into the session cost endpoint and live session UI.

Read the product specification. Keep all sample plan rates, after-hours boundaries and reconnect grace values configurable. Do not hard-code illustrative commercial prices into business logic.

Pricing engine requirements:
1. Accept finalized or current server-derived usage segments, plan configuration, currency and applicable credit policy.
2. Determine standard versus emergency rate for each segment.
3. Apply fixed UTC after-hours boundaries from validated configuration.
4. Support an explicit authorized emergency flag that changes the rate from the flag's effective server timestamp.
5. Split a segment at an after-hours boundary when necessary.
6. Aggregate seconds and apply the agreed rounding policy once at the appropriate final calculation boundary. Avoid per-tick or double rounding.
7. Return a detailed breakdown: seconds, billable minutes, rate, amount, segment type and calculation explanation.
8. Store amounts in integer minor units. Avoid floating-point monetary arithmetic.
9. Expose a clear estimate/final status so users cannot mistake a live estimate for a finalized charge.
10. Keep credit allocation separate from the rate calculation if the credit policy is not finalized; document the boundary.

Tests must cover:
- Standard usage.
- Emergency usage.
- After-hours UTC transition.
- Session crossing the UTC boundary.
- Emergency flag mid-session.
- Zero/short sessions.
- Rounding boundaries.
- Currency minor-unit handling.
- Large durations.
- Client/server timezone differences.

UI:
1. Wire the session view to the cost endpoint.
2. Show current rate and estimated amount to technician and expert.
3. Clearly label the amount as an estimate until finalization.
4. Refresh/resynchronize from server data.

Do not integrate Stripe or mutate credit balances in this prompt.

Acceptance criteria:
- Pricing tests are deterministic and comprehensive.
- No floating-point amount calculations.
- UTC rules are covered.
- Live UI shows server-derived estimated cost.
- Pricing logic can be tested without Firebase, LiveKit or Stripe.
```

**Checkpoint:** Review the sample calculations in the source
specification and ensure the implementation explains any rounding
interpretation.

------------------------------------------------------------------------

## Prompt 10 --- Credit ledger, plan entitlements and overage behavior

**Goal:** Implement customer eligibility and credit accounting before
connecting Stripe.

``` text
Implement the application-side entitlement and credit ledger. This prompt must preserve the specified rule that an active session is never cut off when credits reach zero.

Before coding:
1. Review the source specification's plan examples and open decisions.
2. Write a short decision record for the demo credit policy. Keep uncertain choices configurable.
3. Do not treat minute credits as interchangeable with cash unless the model explicitly defines the conversion and rate treatment.

Implement:
1. Subscription entitlement state in the application, synchronized from a trusted provider adapter later.
2. Prepaid credit grants with source, granted quantity/value, remaining quantity/value, created time, expiry and reference.
3. Subscription-included credit grants with a billing-period reference and reset policy.
4. An append-only credit ledger for grants, consumption, expiry and adjustments.
5. A deterministic allocation service that consumes eligible credits in a documented order.
6. Separate standard/emergency credit eligibility or a value-based credit model, chosen and documented so emergency usage is not accidentally underpriced.
7. An eligibility check for starting a new session: active subscription OR positive eligible prepaid credit balance, following the product specification.
8. A finalization flow that consumes credits against actual finalized usage.
9. If credits reach zero during an active session, continue the session, record excess usage as overage, and do not stop video/session state.
10. A billing summary endpoint showing available credits, pending overage and entitlement status.
11. Customer UI for viewing credit balance and recent ledger activity.

Concurrency:
- Use a transaction or equivalent atomic operation when reserving/consuming credits.
- Prevent two simultaneous sessions from spending the same remaining credit.
- Make consumption idempotent by session/segment reference.
- Use compensating ledger entries for corrections.

Tests:
- Grant and consume credits.
- Expired credits.
- Subscription included credits reset.
- Standard versus emergency consumption.
- Concurrent consumption.
- Zero credits before session start.
- Credits exhausted mid-session.
- Duplicate finalization.
- Overage calculation.

Do not yet connect to Stripe. Use a clearly named development entitlement adapter only for local tests; do not present it as a real subscription.

Acceptance criteria:
- A session cannot start without an active entitlement or positive eligible credits.
- An active session continues when credits are exhausted.
- Ledger balances reconcile exactly.
- Credit consumption is auditable and idempotent.
- UI displays actual application ledger data.
```

**Checkpoint:** Run concurrent-session tests to prove credits cannot be
overspent.

------------------------------------------------------------------------

## Prompt 11 --- Stripe account capability verification and integration design

**Goal:** Verify what the actual Stripe test account supports before
implementing product-specific billing behavior.

``` text
Do not build a speculative Stripe integration. This prompt is a verification and design task.

Inspect the existing Stripe setup and use the Stripe dashboard/account configuration and official documentation available to the developer to verify:
1. The account is in test mode and configured for the intended country/business.
2. Checkout and recurring Billing are available.
3. The required subscription price model is supported.
4. Billing meters and the required usage aggregation are available.
5. Credit grants or the intended Billing credits functionality are available.
6. The planned invoice presentation and usage adjustments are supported.
7. Relevant webhook events are available for the chosen implementation.

Do not paste or expose API secrets. Do not assume a feature is enabled merely because it appears in documentation.

Produce:
- `docs/stripe-capability-matrix.md`
- `docs/decisions/stripe-billing-implementation.md`

The matrix must show capability, evidence/source, test-account status, limitations and fallback.

Design two explicit paths where necessary:
A. Native Stripe feature path, only where verified.
B. Application-ledger fallback that still uses supported Stripe Checkout, subscriptions and invoices without pretending unsupported meter/credit functionality exists.

Important:
- The application ledger remains the detailed source of truth for session usage and minute entitlements.
- Stripe is authoritative for payment/subscription/invoice status.
- Explain exactly how the monthly minimum is represented without double charging subscription plus usage.
- Explain how minute credits map to standard and emergency monetary value.
- Explain how finalized usage reaches invoices.
- Keep the billing provider boundary small and testable.

Do not implement new billing code in this prompt unless a small configuration/documentation correction is essential.

Acceptance criteria:
- Each Stripe capability has verified status or is explicitly marked unverified/unavailable.
- The chosen path does not rely on unsupported products.
- No secret values are printed or committed.
- Billing arithmetic is documented with examples.
- The next prompt can implement the verified design without guessing.
```

**Checkpoint:** Human review is mandatory. Do not proceed with an
unverified Stripe feature path.

------------------------------------------------------------------------

## Prompt 12 --- Stripe customer, Checkout and subscription synchronization

**Goal:** Make customer subscription purchase real in Stripe test mode.

``` text
Implement the verified Stripe customer and subscription path documented in `docs/stripe-capability-matrix.md` and `docs/decisions/stripe-billing-implementation.md`.

Use the official Stripe SDK version already selected for the project.

Backend:
1. Add server-only Stripe initialization using validated secret configuration.
2. Create or retrieve a Stripe Customer for the authenticated customer account. Store the Stripe customer ID in the application customer record.
3. Implement an authenticated Checkout session creation endpoint for the configured plans.
4. Derive plan and price IDs from server-side configuration. Never accept arbitrary price IDs or amounts from the client.
5. Set success and cancel URLs from validated application configuration.
6. Include stable customer/application references in Stripe metadata where appropriate; do not put sensitive data in metadata.
7. Add the minimum webhook endpoint needed to verify Checkout/subscription completion and synchronize entitlement state.
8. Verify webhook signatures against the raw request body.
9. Persist processed Stripe event IDs and make processing idempotent.
10. Handle subscription created, updated, deleted and Checkout completion according to the verified event model.
11. Do not mark a subscription active merely because the browser returns to the success URL. Trust verified Stripe state/webhooks.
12. Wire the Billing page's plan selection to the Checkout endpoint.
13. Display subscription status and renewal/period information from synchronized server data.

Testing:
- Use Stripe test mode and official test mechanisms.
- Test successful Checkout, cancellation, duplicate webhook and subscription update.
- Test invalid webhook signature.
- Test customer mapping and tenant isolation.

Do not implement metered usage or credit purchases in this prompt.

Acceptance criteria:
- Customer admin can select a configured plan and complete Stripe test Checkout.
- Application subscription state changes only after verified Stripe evidence.
- Duplicate webhook delivery does not duplicate state changes.
- Client cannot choose a cheaper price or another customer's Stripe ID.
- UI displays real synchronized subscription state.
```

**Checkpoint:** Complete Checkout and verify the Stripe dashboard and
application agree.

------------------------------------------------------------------------

## Prompt 13 --- Prepaid credit pack purchase and grant fulfillment

**Goal:** Connect the already-tested credit ledger to a real one-time
Stripe purchase.

``` text
Implement prepaid credit pack purchasing using the verified Stripe capability path. Reuse the credit ledger from Prompt 10; do not create a second credit system.

Tasks:
1. Define server-side prepaid pack configuration with stable pack IDs and Stripe Price IDs where applicable.
2. Never accept amount, minutes or credit quantity from the browser as authoritative.
3. Add an authenticated endpoint to create a Stripe Checkout session for a selected configured pack.
4. Add fulfillment logic triggered only by verified successful payment evidence.
5. Create exactly one application credit grant for each successful purchase.
6. Store the Stripe Checkout/payment reference on the grant.
7. Make fulfillment idempotent under duplicate or out-of-order webhook delivery.
8. Handle failed, expired and unpaid Checkout sessions without granting credits.
9. Display available prepaid balance and purchase history in the Billing page.
10. Add a purchase confirmation state based on backend synchronization, not the redirect alone.
11. Keep credit expiry configurable; use 90 days only as the source specification's proposed demo default.
12. If Stripe credit grants are supported and selected, synchronize the application grant with Stripe according to the verified design. If not, clearly use the application ledger and describe the Stripe invoice/payment role accurately.

Tests:
- Successful purchase grants correct pack.
- Duplicate webhook grants once.
- Failed/unpaid checkout grants nothing.
- Wrong tenant cannot view another customer's purchase.
- Expiry and consumption behavior remain correct.
- Pack configuration cannot be tampered with by client.

Acceptance criteria:
- Customer buys a real test-mode pack.
- Credit balance increases only after verified payment.
- Purchase appears in the application ledger.
- Existing session credit consumption uses the purchased grant.
- No second or duplicate credit balance system exists.
```

**Checkpoint:** Buy a pack, inspect its Stripe payment and application
ledger grant, then consume some of it in a test session.

------------------------------------------------------------------------

## Prompt 14 --- Finalized usage submission and Stripe metering/invoice integration

**Goal:** Connect the immutable usage ledger to the verified Stripe
billing model.

``` text
Implement finalized session usage submission and invoice integration using only the approach verified in Prompt 11.

Before coding, restate the selected billing model and show a worked example demonstrating that subscription minimum, included credits, prepaid credits and overage cannot double-charge the customer.

Implementation:
1. Add a billing adapter interface with one production implementation for the verified Stripe path and a test implementation for automated tests. Keep the interface small.
2. Trigger usage submission only after a session has been finalized and its ledger entries are immutable.
3. Convert standard and emergency segments into the exact supported Stripe usage representation. Use the actual configured meter/event schema; do not invent event fields.
4. Include stable idempotency identifiers tied to finalized internal usage records.
5. Persist submission status, Stripe references, retry count and last error.
6. Retry transient failures safely with backoff.
7. Do not silently mark usage submitted when Stripe rejects it.
8. Reconcile internal finalized usage against accepted Stripe usage records where the API supports retrieval.
9. Implement the selected monthly minimum model without charging both a full minimum subscription and all usage on top unless that is explicitly the intended commercial model.
10. Ensure credit deductions and overage are reflected consistently in invoice line items or supporting invoice detail.
11. Add an invoice listing/detail endpoint and wire it to the Billing UI.
12. Show invoice status, period, amount due, amount paid and session-level supporting usage.
13. If native meter/credit functionality is unavailable, use the documented application-ledger fallback and supported Stripe invoice approach. Label the fallback accurately.

Testing:
- Successful usage submission.
- Duplicate submission.
- Retry after transient failure.
- Permanent rejection.
- Standard and emergency usage.
- Credit deductions.
- Monthly minimum floor.
- High usage exceeding minimum.
- Invoice reconciliation.

Acceptance criteria:
- Finalized usage is submitted once logically, even if retries occur.
- Internal ledger remains auditable.
- Stripe invoice/payment status is synchronized from verified events.
- Invoice breakdown agrees with the documented calculation.
- No unsupported Stripe feature is represented as active.
```

**Checkpoint:** Generate an invoice from a completed session and
manually reconcile every amount.

------------------------------------------------------------------------

## Prompt 15 --- Customer-configurable emergency authorization and audit trail

**Goal:** Complete the selected hybrid emergency pricing control.

``` text
Implement customer-configurable emergency authorization and wire it into the existing session and pricing workflow.

Tasks:
1. Define a customer-owned emergency policy with allowed roles and any required approval mode.
2. Provide a default demo policy, clearly marked as configurable.
3. Add customer billing-admin settings UI to configure which roles may flag an emergency.
4. Add a backend authorization check for emergency activation. Never rely on a hidden or disabled UI control.
5. When an authorized user flags an emergency, record:
   - customer ID,
   - session ID,
   - actor user ID and role,
   - server timestamp,
   - reason,
   - previous rate,
   - new rate,
   - policy version/reference.
6. Make the rate transition effective from the server-recorded event time.
7. Reject unauthorized attempts and audit them without exposing sensitive details.
8. Ensure after-hours UTC pricing remains automatic and cannot be disabled by customer policy.
9. Update live session UI to show emergency status and who authorized it where appropriate.
10. Ensure finalized billing segments reflect the correct rate transition.
11. Add tests for every supported role, disallowed roles, policy changes, after-hours behavior and duplicate emergency requests.

If supervisor approval is required by the selected policy, implement the pending-approval state before applying the emergency flag. Do not assume approval is required if the policy says immediate authorization.

Acceptance criteria:
- Customer admin can configure allowed roles.
- Backend enforces the policy.
- Emergency rate changes are auditable.
- After-hours pricing remains automatic.
- Invoice usage uses the correct effective timestamps.
```

**Checkpoint:** Test both an authorized and unauthorized emergency flag,
plus an automatic after-hours transition.

------------------------------------------------------------------------

## Prompt 16 --- End-to-end UI wiring and coherent user journeys

**Goal:** Remove disconnected feature pages and make the entire product
usable from its normal entry points.

``` text
Perform an integration pass across the existing application. Do not add new major product capabilities. Your goal is to wire all implemented backend features into complete user journeys.

Walk these journeys in the actual UI:

A. Customer onboarding:
- Sign in.
- View customer dashboard.
- Select subscription.
- Complete Stripe Checkout.
- Return and see verified subscription status.

B. Rig setup:
- Create rig.
- Generate QR.
- Pair rig-side client.
- See paired status.

C. Remote assistance:
- Technician requests support.
- Expert accepts.
- Both clients join LiveKit.
- Session becomes active.
- Both see authoritative timer and estimated cost.
- Pause/reconnect/end behavior is clear.

D. Billing:
- View available credits.
- Purchase credit pack.
- See verified grant.
- Complete a session.
- See finalized usage and credit consumption.
- See overage where applicable.
- View Stripe invoice/payment status.

E. Emergency:
- Configure allowed emergency roles.
- Trigger emergency as authorized user.
- Verify rate transition and audit record.
- Verify after-hours automatic pricing.

Tasks:
1. Find and remove or complete any placeholder page that blocks a journey.
2. Ensure every button performs its stated action and has loading/error/success states.
3. Ensure no fake hard-coded billing/session data appears in normal flows.
4. Ensure route guards and API authorization agree.
5. Add navigation links between related records (rig -> sessions, session -> billing detail, invoice -> supporting usage).
6. Ensure the rig-side client and web console use the same backend session IDs and states.
7. Add responsive and accessibility fixes for the actual workflows.
8. Update README with a concise demo walkthrough.
9. Add automated UI/API integration tests for the critical journeys.

Do not create a separate demo-only implementation. The demo must use the same services and UI paths as the product.

Acceptance criteria:
- All five journeys can be completed through the application.
- No primary action is a dead button.
- No success state is shown before backend confirmation.
- All displayed financial data comes from the ledger or Stripe synchronization.
- All new code is reachable from a real application path.
```

**Checkpoint:** Ask a tester unfamiliar with the code to complete the
demo using only the README.

------------------------------------------------------------------------

## Prompt 17 --- Reliability, concurrency, security and operational hardening

**Goal:** Review the integrated system for failure modes that could
cause unauthorized access, lost usage or incorrect charges.

``` text
Conduct a targeted reliability and security hardening pass on the implemented RemoteRig Expert MVP. Do not add new product features.

Review and test:
1. Tenant isolation across every customer-owned API and database query.
2. Role and permission enforcement on every privileged action.
3. Firebase token verification and session expiration.
4. QR token entropy, hashing, expiry, one-time use and replay resistance.
5. LiveKit token scope and expiry.
6. Session transition concurrency and duplicate requests.
7. Server-authoritative timestamps and UTC boundaries.
8. Credit grant/consumption concurrency and ledger reconciliation.
9. Stripe webhook signature validation, event idempotency and out-of-order handling.
10. Usage submission retries and reconciliation.
11. Secrets exposure in logs, client bundles and error messages.
12. Rate limiting or abuse protection on authentication-sensitive and session-creation endpoints.
13. Audit log completeness for pricing and permission changes.
14. Database indexes and query patterns required by the implemented UI.

Add tests for realistic failure conditions. Use emulators/test mode where possible.

Add:
- `docs/security-review.md`
- `docs/operational-runbook.md`

The runbook must explain:
- how to start the system,
- required environment variables by name,
- how to run tests,
- how to inspect a session,
- how to inspect a credit ledger,
- how to retry failed Stripe usage submission safely,
- how to identify webhook failures,
- how to rotate credentials,
- how to respond to a billing discrepancy.

Do not claim production readiness or offshore safety certification. Clearly state what remains unvalidated.

Acceptance criteria:
- No known cross-tenant access path remains.
- Duplicate financial events are idempotent.
- Session and credit concurrency tests pass.
- Secrets are not exposed.
- Failure recovery steps are documented and actionable.
- All checks pass or unresolved issues are explicitly listed.
```

**Checkpoint:** Review security and billing behavior before running the
final demo.

------------------------------------------------------------------------

## Prompt 18 --- Full acceptance test, seeded demo and final wiring

**Goal:** Prove the entire product from subscription purchase to invoice
payment using the real integrated code paths.

``` text
Prepare and execute the final RemoteRig Expert hackathon acceptance demo. Use the existing product flows; do not build a separate fake demo app.

Tasks:
1. Review the complete product specification and this prompt pack.
2. Create a safe, repeatable demo setup using test-mode Stripe products/prices and clearly identified demo customer accounts.
3. Provide a seed script only for non-financial demo entities such as sample users/rigs, and make it idempotent. Do not seed fake paid subscriptions or pretend payments occurred.
4. Document the exact Stripe test-mode setup that must be performed manually.
5. Verify the following scenario end-to-end:
   - International contractor signs in.
   - Contractor completes test Checkout for a plan.
   - Verified webhook activates subscription.
   - Contractor creates a rig and QR code.
   - Rig-side client pairs.
   - Technician requests help.
   - Expert accepts.
   - Both join LiveKit and exchange audio/video.
   - Session begins billable time only after the required connection state.
   - Cost estimate updates from server data.
   - Emergency rate activates through an authorized flag or UTC after-hours rule.
   - Credit balance is consumed.
   - Session continues after credits are exhausted.
   - Overage is recorded.
   - Session finalizes and usage is submitted.
   - Invoice is generated and visible.
   - Test payment succeeds.
   - Verified webhook updates payment status.
6. Capture a test report with timestamps, session IDs, usage segments, credit ledger entries, Stripe references and invoice totals. Do not include secrets or personal data.
7. Verify the arithmetic independently from raw usage segments.
8. Run all unit, integration, end-to-end, lint and type-check commands.
9. Fix any integration failures.
10. Update README with a 5–7 minute judge-facing demo script and a troubleshooting section.
11. Update `docs/implementation-status.md` with completed, deferred and blocked items.

Acceptance criteria:
- The entire demo uses the same production-intended application paths, with Stripe test mode.
- Video/audio works between two real clients or documented test clients.
- Every financial amount can be traced to ledger entries and Stripe references.
- Webhook-driven status is verified.
- No fake payment, fake usage submission or fake invoice is presented as real.
- All critical tests pass.
- Known limitations are documented honestly.
```

**Final checkpoint:** Freeze feature development. Rehearse the demo from
a clean start and retain the test evidence.

------------------------------------------------------------------------

## 7. Right-sizing review: why these increments are safe

The prompts were reviewed and split again where a single step would
otherwise combine multiple risky concerns.

  -----------------------------------------------------------------------
  Risky area              Deliberate split        Why
  ----------------------- ----------------------- -----------------------
  Authentication +        Prompts 3 and 4         Prove identity/tenant
  application pages                               security before adding
                                                  navigation

  QR pairing + remote     Prompts 5 and 6         Device identity can be
  session                                         tested independently
                                                  from expert workflow

  Video + billing clock   Prompts 7 and 8         A media connection is
                                                  not automatically a
                                                  billable session

  Timing + pricing        Prompts 8 and 9         First prove seconds are
                                                  correct, then convert
                                                  them to money

  Pricing + credits       Prompts 9 and 10        Prevent credit rules
                                                  from obscuring rate
                                                  calculation

  Credits + Stripe        Prompts 10 and 11--13   Prove internal ledger
                                                  behavior before
                                                  external payment
                                                  fulfillment

  Stripe subscription +   Prompts 12 and 14       Subscription
  usage                                           eligibility is a
                                                  smaller, independently
                                                  testable integration

  Emergency pricing +     Prompt 15 after billing Authorization must
  authorization                                   change the same
                                                  existing billing
                                                  segments, not create a
                                                  second billing path

  Individual features +   Prompts 16--18          Integration, hardening
  complete UX                                     and demo proof happen
                                                  after the feature
                                                  contracts are stable
  -----------------------------------------------------------------------

### Is each prompt small enough?

Each prompt has: - one primary outcome, - a bounded set of related
changes, - explicit dependencies, - an integration point into the
running product, - testable acceptance criteria, - a checkpoint before
the next increment.

The highest-complexity prompts are 8, 10, 14 and 17. They are kept as
single prompts because each represents one coherent domain boundary, but
the coding LLM should implement their numbered tasks in order and test
after each task. If the repository is very small or the coding agent
struggles, split those prompts into sub-prompts without changing their
dependency order.

### No orphan-code rule

Every prompt must either: - wire its new code into a user-visible flow,
or - exercise it through a test that is part of the application's build.

A service that is neither called by the application nor tested is not
considered complete. Do not create speculative abstractions for future
AI, telemetry, spare-parts or multi-rig capabilities.

------------------------------------------------------------------------

## 8. Recommended execution cadence

For each prompt:

1.  **Read:** Re-open the specification sections and inspect relevant
    code.
2.  **Plan:** Ask the coding LLM to list files it intends to change and
    the smallest implementation sequence.
3.  **Implement:** Make only the requested increment.
4.  **Integrate:** Wire it into an existing route, client or workflow in
    the same prompt.
5.  **Test:** Run focused tests first, then full checks.
6.  **Review:** Inspect the diff for secrets, unrelated refactors, fake
    behavior, dead code and missing authorization.
7.  **Checkpoint:** Commit the working increment.
8.  **Proceed:** Start the next prompt only after acceptance criteria
    pass.

Suggested Git commit pattern:

``` text
chore: document implementation baseline
chore: establish validated project foundation
feat: add shared domain contracts
feat: add firebase authentication and tenancy
feat: add authenticated application shell
feat: add rig management and QR pairing
feat: add remote assistance request workflow
feat: integrate livekit sessions
feat: add authoritative session usage ledger
feat: add pricing engine and live estimates
feat: add credit ledger and overage handling
docs: verify stripe billing capabilities
feat: add stripe checkout and subscriptions
feat: add prepaid credit purchases
feat: submit finalized usage and generate invoices
feat: add emergency authorization policies
feat: wire end-to-end customer and expert journeys
security: harden billing and session workflows
test: complete hackathon acceptance demo
```

Do not use a commit message if the increment has not passed its tests.

------------------------------------------------------------------------

## 9. Decisions to resolve before production

The hackathon can proceed with clearly marked demo defaults, but these
decisions must be finalized before real customers are charged:

1.  Exact smart-glasses manufacturer, model, operating system and
    supported SDK.
2.  Whether the minimum commitment is a pure spend floor or includes a
    specific number of minutes.
3.  Whether emergency usage can consume prepaid credits and how its
    value is calculated.
4.  Whether an emergency flag takes effect immediately or requires
    supervisor approval.
5.  Whether reconnect grace resets after each reconnection or is
    cumulative.
6.  Final UTC after-hours window.
7.  Whether unused subscription-included credits expire or roll over.
8.  Final prepaid credit expiry and refund policy.
9.  Stripe account support for the exact meter and credit features
    selected.
10. Tax, invoicing, cross-border payment, privacy, data residency and
    customer contractual requirements.
11. Operational rules for expert availability, escalation and safe use
    in hazardous environments.

These are not reasons to block a test-mode MVP. They are reasons not to
present demo assumptions as production policy.

------------------------------------------------------------------------

## 10. Final recommendation

Build the MVP in this order:

**Identity and tenancy → rig pairing → expert request → live video →
authoritative session ledger → pricing → credits → Stripe
subscription/Checkout → usage/invoice integration → emergency
authorization → complete UI wiring → hardening → demo.**

The strongest hackathon story is a real remote consultation that
produces a transparent, auditable bill. Keep the video experience simple
and reliable; spend the engineering effort on correct connected-time
measurement, rate transitions, credit consumption, overage behavior, and
verified Stripe events.

**The product is not done when the individual screens exist. It is done
when one customer can complete the whole journey and every amount on the
invoice can be traced back to a server-recorded session segment.**
