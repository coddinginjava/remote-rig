# Developer-ready product specification: RemoteRig Expert

**MAKE IT COUNT HACKATHON · TRACK 1: USAGE-BASED BILLING**

Specification v1.0 · Stripe-first architecture

## 1. Executive summary

**Product:** RemoteRig Expert --- a remote technical assistance and
usage-based billing platform for offshore oil and gas operations.

**One-line pitch:** Connect an oil rig technician wearing smart glasses
to an expert engineer in India, resolve equipment issues remotely, and
automatically charge the customer based on expert-connected time, with
dynamic emergency pricing.

### The problem

Oil and gas operators working in geographically remote locations often
need specialist engineering assistance. Bringing an expert physically to
an offshore rig can be expensive and time-consuming.

Indian engineering service providers can offer remote assistance, but
traditional consulting contracts make it difficult to charge dynamically
based on:

-   Actual expert consultation time.
-   Emergency and after-hours support.
-   Prepaid service commitments.
-   Monthly minimum usage commitments.
-   Additional usage beyond prepaid credits.

### The solution

RemoteRig Expert connects three parties:

1.  **Oil rig operator / contractor:** The international customer
    purchasing remote assistance.
2.  **Rig technician:** The person wearing smart glasses and operating
    the equipment.
3.  **Indian remote expert:** The engineer who joins the session through
    a web application.

The platform manages the live consultation, calculates usage, applies
the correct billing rate, and generates an itemized invoice.

### Hackathon positioning

The key differentiator is not simply video calling with smart glasses.
It is the combination of:

-   A real industrial customer and operational use case.
-   Usage-based billing.
-   Prepaid credit grants.
-   Monthly minimum commitments.
-   Emergency and after-hours pricing.
-   Automatic overage billing.
-   Transparent, session-level invoicing.

This aligns with the hackathon brief's emphasis on combining multiple
Stripe products into a working, end-to-end payment experience.

## 2. Target customer and business model

### Primary customer

International oil and gas contractors operating offshore oil rigs in:

-   Middle East (UAE, Saudi Arabia, Qatar).
-   Africa (Nigeria, Angola).
-   Southeast Asia (Indonesia, Malaysia).

These are illustrative target markets, not confirmed customers.

### Who pays whom?

The **international oil rig operator or contractor pays the Indian
remote engineering service provider**.

The Indian engineering company owns the RemoteRig Expert platform and
employs or contracts the engineers.

The rig technician and the Indian engineer are users of the service, not
separate payment recipients.

This is important for the demo: we are demonstrating a direct B2B
service relationship, not a marketplace that collects money and
distributes payouts to multiple experts.

### Revenue model

The platform combines five commercial components:

  Component                     Purpose
  ----------------------------- ------------------------------------------
  Monthly minimum fee           Guarantees baseline recurring revenue
  Standard connected minutes    Normal remote assistance
  Emergency connected minutes   Premium support pricing
  Prepaid minute packs          Advance customer commitment
  Overage charges               Collects usage exceeding prepaid credits

All prices below are configurable. The \$1.50/minute standard rate is an
illustrative starting point from the concept.

## 3. Pricing and billing specification

This is the most important part of the hackathon implementation.

### 3.1 Proposed pricing plans

I recommend three customer plans. These are proposed demo configurations
rather than previously agreed commercial prices.

#### Starter --- Remote Support

**\$299/month**

For smaller contractors.

-   \$1.50 per standard connected minute.
-   \$3.00 per emergency minute.
-   No included minutes.
-   Monthly minimum commitment: \$299.

#### Professional --- Operations Support

**\$999/month** --- Recommended demo plan

For regular offshore operations.

-   \$1.25 per standard connected minute.
-   \$2.50 per emergency minute.
-   300 included standard-minute credits.
-   Monthly minimum commitment: \$999.

#### Enterprise --- Critical Operations

**\$2,499/month**

For multiple rigs and continuous operations.

-   \$1.00 per standard connected minute.
-   \$2.00 per emergency minute.
-   1,000 included standard-minute credits.
-   Monthly minimum commitment: \$2,499.
-   Priority expert availability.

**Important billing distinction:** The monthly minimum is a minimum
total monthly service charge, not an additional fee on top of usage.
Included credits and qualifying usage count toward that commitment.

For the hackathon, this gives us a meaningful example of recurring
billing, metered usage, credits, and different usage rates.

### 3.2 Prepaid minute packs

Customers can purchase additional credits through Stripe Checkout.

  Pack                 Credits   Illustrative price
  ------------ --------------- --------------------
  Basic            100 minutes                \$135
  Operations       500 minutes                \$600
  Enterprise     1,500 minutes              \$1,500

Requirements:

-   Credits are purchased upfront.
-   Successful payment creates a corresponding credit grant.
-   Credits are associated with a customer account.
-   Credit balances are visible in the customer dashboard.
-   Credits are consumed according to the configured allocation policy.
-   Credit purchases appear in payment history.
-   Expiry and rollover rules must be configurable.

For the initial demo, use a 90-day expiry for prepaid packs, while
subscription-included credits reset monthly.

### 3.3 Emergency pricing

The selected pricing approach is **hybrid**.

Emergency pricing applies in two situations:

1.  Automatically when a session occurs during the configured
    after-hours window.
2.  When an authorized user explicitly flags a session as an emergency
    during normal operating hours.

The after-hours window is fixed in UTC and shared across customers.

For example:

  UTC time       Rate
  -------------- -----------
  06:00--17:59   Standard
  18:00--05:59   Emergency

These hours are illustrative configuration values and can be changed
before the demo.

### 3.4 Emergency authorization

The selected requirement is customer-configurable permissions.

Each oil rig contractor configures which roles can authorize emergency
billing.

Proposed roles:

  -----------------------------------------------------------------------
  Role                                Permissions
  ----------------------------------- -----------------------------------
  Rig technician                      Start and participate in sessions

  Remote expert                       Join and manage sessions

  Rig supervisor                      Approve emergency status

  Customer billing admin              Configure authorization policies
                                      and pricing

  Platform admin                      Manage global configuration
  -----------------------------------------------------------------------

The customer can choose whether the technician, remote expert,
supervisor, or a combination can flag emergencies.

**Important control:** Every emergency flag must record who initiated
it, when it was initiated, the reason, and the resulting rate change.

After-hours pricing cannot be disabled by a user because it is
determined by the platform's UTC clock.

### 3.5 Connected-time calculation

The billable unit is one expert-connected minute.

Proposed billing rules:

  Event                            Billing
  -------------------------------- -----------------------
  Technician starts session        No charge
  Expert joins                     Billing starts
  Active consultation              Billable
  Expert disconnects               Billing pauses
  Temporary network interruption   2-minute grace period
  Reconnection within grace        No new session
  Session explicitly paused        Not billable
  Session ended                    Billing stops

**Rounding rule:** Aggregate billable seconds for each session and round
up once to the nearest whole minute.

Example:

-   Actual billable time: 12 minutes 20 seconds.
-   Billable time: 13 minutes.
-   Standard rate: \$1.50.
-   Session charge: \$19.50.

If a session crosses into the after-hours window, its standard and
emergency portions are calculated separately.

For simplicity, each rate segment is rounded to the nearest whole minute
only at the final session calculation, with a single minimum one-minute
charge per session. The implementation must prevent rounding the same
seconds twice.

### 3.6 Credit consumption and overages

The selected requirement from our brainstorming is:

**Never terminate an active consultation simply because prepaid credits
reach zero.**

Instead:

1.  Consume available eligible credits.
2.  Record additional usage as overage.
3.  Complete the consultation.
4.  Add the overage to the customer's next invoice.

This is a key customer-trust mechanism.

If the customer has neither an active subscription nor positive prepaid
credits, a new session cannot begin.

### 3.7 Monthly invoice calculation

The monthly invoice should account for:

-   Subscription minimum.
-   Standard usage.
-   Emergency usage.
-   Included credits.
-   Prepaid credit consumption.
-   Overage charges.
-   Applicable adjustments.

The billing engine must ensure customers are not charged twice for the
same usage.

A recommended calculation:

\[ `\text{Monthly Bill}`{=tex} =
`\max`{=tex}(`\text{Monthly Minimum}`{=tex},`\text{Net Usage Charges}`{=tex})
\]

Here, net usage charges account for applicable included and prepaid
credits.

For the Professional plan, assume:

-   Monthly minimum: \$999.
-   Standard usage: 500 minutes × \$1.25 = \$625.
-   Emergency usage: 100 minutes × \$2.50 = \$250.
-   Included credits: 300 minutes × \$1.25 = \$375.

Total net usage: \$500.

Final minimum service charge: \$999.

If net usage rises to \$1,500, the final bill becomes \$1,500.

**Implementation note:** The developer must model credits and minimum
commitments explicitly. Stripe invoice calculations should be the source
of truth for payable amounts; the application's ledger should provide
the supporting usage and credit audit trail.

## 4. Functional requirements

### 4.1 Customer web console

The web console is used by customer administrators and supervisors.

Required capabilities:

-   Create and manage contractor accounts.
-   Create and manage oil rigs.
-   Generate QR pairing codes.
-   View connected smart glasses.
-   Assign devices to rigs.
-   View active and completed sessions.
-   Configure billing plans.
-   Purchase prepaid credits.
-   Configure emergency authorization.
-   View monthly usage and invoices.
-   View customer payment history.

### 4.2 Native smart glasses application

**Primary rig-side client**

The native glasses app is the main interface used by offshore
technicians.

Core functionality:

1.  Device registration and authentication.
2.  QR-based rig pairing.
3.  Start remote assistance.
4.  Stream camera video and microphone audio.
5.  Receive audio instructions from the remote expert.
6.  Display connection status.
7.  Display session timer.
8.  Display live cost incurred.
9.  Display emergency pricing status.
10. End session.

The app should use large, high-contrast, glanceable elements.
Technicians should not need to interact with complicated menus while
working.

A companion phone interface should provide an alternative client for
development and demonstration purposes.

### 4.3 Remote expert web application

The Indian engineer accesses a browser-based expert console.

Required features:

-   View incoming assistance requests.
-   Accept or reject sessions.
-   View the technician's live camera feed.
-   Two-way audio communication.
-   Session timer.
-   Current billing rate.
-   Live accumulated session cost.
-   Emergency status.
-   End session.
-   View session history.

### 4.4 Live billing interface

The technician and expert should see a continuously updated session
cost.

Example:

**RemoteRig Expert --- Connected**

-   Rig: RIG-NAIROBI-001
-   Session: RR-1024
-   Connected time: 12:34
-   Current rate: \$1.50/minute
-   Estimated cost so far: \$19.50
-   Credits remaining: 87 minutes
-   Billing mode: Standard

The live cost is an estimate, not a payment transaction. Final billing
is calculated using the authoritative session ledger.

## 5. End-to-end user journeys

### Journey A: Customer onboarding

1.  Customer visits RemoteRig Expert.
2.  Customer selects a subscription plan.
3.  Customer completes Stripe Checkout.
4.  Stripe sends a successful payment webhook.
5.  The platform activates the subscription.
6.  Customer enters the admin console.
7.  Customer creates a rig.
8.  Platform generates a unique pairing QR code.
9.  Customer downloads the glasses app and pairs the device.

### Journey B: Starting a remote support session

1.  Technician opens the glasses app.
2.  Technician scans the QR code.
3.  Application validates the device and rig association.
4.  Technician selects Start Assistance.
5.  Backend verifies billing eligibility.
6.  A support request appears in the expert console.
7.  Engineer accepts the request.
8.  Video and audio streaming begin.
9.  Session becomes billable.
10. Live timer and cost display start.

### Journey C: Emergency session

1.  Session begins at the standard rate.
2.  The UTC after-hours window begins, or an authorized user flags an
    emergency.
3.  Backend determines the applicable emergency rate.
4.  A new billing segment is created.
5.  Live cost display updates.
6.  Session continues without interruption.
7.  Invoice contains separate standard and emergency usage entries.

### Journey D: Credits exhausted during a session

1.  Customer has 10 prepaid minutes remaining.
2.  A consultation exceeds 10 minutes.
3.  The 10 available minutes are consumed.
4.  Additional usage continues accumulating.
5.  Session remains active.
6.  Customer sees that usage is now accruing as overage.
7.  The next invoice includes the outstanding usage.

### Journey E: Session completion and invoicing

1.  Technician or expert ends the session.
2.  Backend stops the billing clock.
3.  Session duration is finalized.
4.  Billing segments are calculated.
5.  Usage events are recorded.
6.  Customer dashboard displays the completed session.
7.  Stripe Billing processes the usage in the applicable billing cycle.
8.  An invoice is generated.
9.  Customer receives the invoice and session breakdown.
10. Customer pays using a Stripe test card.

## 6. Technical architecture

### 6.1 Recommended technology stack

  -----------------------------------------------------------------------
  Layer                   Technology              Purpose
  ----------------------- ----------------------- -----------------------
  Glasses application     React Native            Rig-side native app

  Phone fallback          React Native            Companion demo client

  Expert console          Next.js / React         Browser-based expert
                                                  interface

  Customer console        Next.js / React         Administration and
                                                  billing

  Backend                 Node.js + TypeScript    Business logic and APIs

  Database                Firebase Firestore      Customer, rig, device
                                                  and session data

  Authentication          Firebase Auth           User authentication and
                                                  roles

  Real-time updates       Firestore listeners     Live session and cost
                                                  updates

  Video streaming         LiveKit Cloud           WebRTC video and audio

  Payments                Stripe                  Subscription and
                                                  payment processing

  Billing                 Stripe Billing          Subscriptions, meters
                                                  and invoices

  Hosting                 Firebase Hosting /      Web and backend
                          Cloud Run               deployment
  -----------------------------------------------------------------------

**Why LiveKit?**

Live video is the technically hardest part of this concept. Using a
pre-built WebRTC provider allows the team to focus on the billing
innovation instead of implementing a video infrastructure from scratch.

The architecture should keep video transport separate from billing
calculations.

### 6.2 High-level architecture

``` mermaid
flowchart TB
    subgraph Rig["Oil Rig"]
        Glasses["Smart Glasses App"]
        Phone["Phone Fallback"]
    end

    subgraph Expert["India"]
        Web["Expert Web Console"]
    end

    subgraph Platform["RemoteRig Platform"]
        API["Backend API"]
        Auth["Authentication & RBAC"]
        Session["Session Manager"]
        Billing["Billing Engine"]
        Ledger["Usage & Credit Ledger"]
        DB[("Firestore")]
    end

    subgraph Video["Video Infrastructure"]
        RTC["LiveKit WebRTC"]
    end

    subgraph Stripe["Stripe"]
        Checkout["Checkout"]
        Subs["Subscriptions"]
        Meter["Billing Meters"]
        Invoice["Invoicing"]
        Webhooks["Stripe Webhooks"]
    end

    Glasses --> API
    Phone --> API
    Web --> API

    Glasses <--> RTC
    Web <--> RTC

    API --> Auth
    API --> Session
    Session --> Billing
    Billing --> Ledger
    Session --> DB
    Ledger --> DB

    Billing --> Meter
    API --> Checkout
    Checkout --> Subs
    Subs --> Invoice
    Invoice --> Webhooks
    Webhooks --> API
    API --> DB
```

### 6.3 Application boundaries

**Glasses app**

-   Camera and microphone access.
-   QR scanning.
-   Session controls.
-   Live status and cost display.
-   Audio output.

**Expert web app**

-   Video viewer.
-   Session controls.
-   Billing information.
-   Emergency controls.

**Backend**

-   Session lifecycle management.
-   Billing eligibility checks.
-   Connected-time calculation.
-   Rate determination.
-   Credit allocation.
-   Usage event recording.
-   Stripe API integration.

**Stripe**

-   Customer records.
-   Products and prices.
-   Subscriptions.
-   Metered usage.
-   Credit grants, where supported.
-   Checkout payments.
-   Invoices and payment status.

### 6.4 Backend API design

Recommended API endpoints:

  Method   Endpoint                        Purpose
  -------- ------------------------------- -------------------------
  POST     `/api/rigs`                     Create a rig
  POST     `/api/devices/pair`             Pair device using QR
  POST     `/api/sessions`                 Request new session
  POST     `/api/sessions/:id/join`        Expert joins session
  POST     `/api/sessions/:id/end`         End session
  POST     `/api/sessions/:id/emergency`   Flag emergency
  POST     `/api/sessions/:id/pause`       Pause billing
  GET      `/api/sessions/:id`             Get session details
  GET      `/api/sessions/:id/cost`        Get estimated cost
  GET      `/api/billing/summary`          Get billing summary
  POST     `/api/billing/checkout`         Create Checkout session
  POST     `/api/billing/credits`          Purchase credit pack
  GET      `/api/billing/invoices`         Retrieve invoices
  POST     `/api/stripe/webhook`           Process Stripe events

All endpoints require authentication and appropriate role-based
authorization, except publicly accessible Stripe webhook endpoints,
which require signature verification.

## 7. Data model and handling

Use Firestore as the operational database. Stripe remains authoritative
for payments, subscriptions and invoice status.

### 7.1 Core collections

**customers**

  Field              Type
  ------------------ -----------
  customerId         String
  companyName        String
  country            String
  stripeCustomerId   String
  subscriptionId     String
  billingStatus      String
  createdAt          Timestamp

**users**

  Field         Type
  ------------- ---------
  userId        String
  customerId    String
  name          String
  email         String
  role          String
  permissions   Array
  active        Boolean

**rigs**

  Field             Type
  ----------------- --------
  rigId             String
  customerId        String
  rigName           String
  location          String
  pairingCodeHash   String
  deviceId          String
  status            String

**devices**

  Field             Type
  ----------------- -----------
  deviceId          String
  customerId        String
  rigId             String
  deviceType        String
  pairingStatus     String
  lastConnectedAt   Timestamp

**sessions**

  Field                  Type
  ---------------------- -----------
  sessionId              String
  customerId             String
  rigId                  String
  deviceId               String
  technicianId           String
  expertId               String
  status                 String
  requestedAt            Timestamp
  expertJoinedAt         Timestamp
  endedAt                Timestamp
  totalBillableSeconds   Number
  billableMinutes        Number
  totalCost              Number
  currency               String

**billingSegments**

A session can contain multiple billing segments.

  Field             Type
  ----------------- -----------
  segmentId         String
  sessionId         String
  startTime         Timestamp
  endTime           Timestamp
  rateType          String
  ratePerMinute     Number
  durationSeconds   Number
  billableMinutes   Number
  amount            Number

**creditLedger**

  Field             Type
  ----------------- -----------
  entryId           String
  customerId        String
  sessionId         String
  transactionType   String
  minutes           Number
  amount            Number
  timestamp         Timestamp
  referenceId       String

**stripeEvents**

  Field           Type
  --------------- -----------
  eventId         String
  stripeEventId   String
  eventType       String
  processed       Boolean
  processedAt     Timestamp

### 7.2 Session state machine

``` mermaid
stateDiagram-v2
    [*] --> Requested
    Requested --> Accepted
    Requested --> Cancelled
    Accepted --> Connecting
    Connecting --> Active
    Connecting --> Failed
    Active --> Paused
    Paused --> Active
    Active --> Reconnecting
    Reconnecting --> Active
    Reconnecting --> Ended
    Active --> Ended
    Active --> Failed
    Ended --> Finalized
    Finalized --> Invoiced
```

Only the `Active` state accrues billable time, subject to the
grace-period and pause policies.

The session lifecycle must be idempotent: duplicate start, join, end or
reconnect requests must never generate duplicate billing.

### 7.3 Data integrity rules

-   Use server timestamps, never client timestamps, as the authoritative
    billing clock.
-   Store all billing timestamps in UTC.
-   Store currency as an ISO currency code.
-   Store monetary values in integer minor units (for example, cents).
-   Keep original session events immutable.
-   Store all rate changes in an audit log.
-   Associate every Stripe usage event with an internal session and
    segment ID.
-   Maintain a unique idempotency key for every usage submission.
-   Do not allow a client application to directly modify billing totals.

## 8. Stripe integration specification

The hackathon's core requirement is to demonstrate several Stripe
products working together, rather than simply accepting a payment. The
source document specifically recommends Billing, meters, credits,
Checkout and Payment Links for Indian-account demos.

### 8.1 Stripe product configuration

Create the following Stripe Products:

  Stripe Product             Purpose
  -------------------------- ---------------------------
  RemoteRig Starter          Starter subscription
  RemoteRig Professional     Professional subscription
  RemoteRig Enterprise       Enterprise subscription
  Standard Expert Minutes    Standard metered usage
  Emergency Expert Minutes   Emergency metered usage
  Prepaid Credit Packs       One-time credit purchases

Each product should have its own configured prices.

### 8.2 Stripe capabilities to demonstrate

**1. Stripe Checkout**

Customers subscribe to a plan or purchase a prepaid minute pack using a
hosted Checkout page.

**2. Stripe Billing**

Manages recurring subscriptions, monthly minimum commitments and
renewals.

**3. Stripe Billing Meters**

Records standard and emergency connected minutes as separate usage
dimensions or event categories, depending on the meter configuration.

**4. Stripe Billing Credits**

Represents prepaid or included credit entitlements using supported
credit grant functionality. The application maintains the detailed
minute ledger.

**5. Stripe Invoicing**

Produces recurring invoices with subscription and usage charges, plus
session-level supporting detail.

**6. Stripe Webhooks**

Synchronizes subscription, Checkout, payment and invoice events with the
application.

### 8.3 Meter event design

Recommended meter events:

  Event name                  Fields
  --------------------------- -----------------------------------
  `standard_expert_minute`    customer_id, session_id, quantity
  `emergency_expert_minute`   customer_id, session_id, quantity

Each event should include the Stripe customer identifier and an
idempotency identifier in the appropriate event payload.

**Important implementation consideration:** Stripe meters aggregate
usage; they are not a real-time session clock. The backend calculates
authoritative usage and submits finalized usage records. The live
glasses cost display comes from the application billing engine, not from
waiting for Stripe meter aggregation.

### 8.4 Webhook implementation

Handle at least these Stripe events:

  -----------------------------------------------------------------------
  Stripe event                        Application action
  ----------------------------------- -----------------------------------
  `checkout.session.completed`        Activate subscription or grant
                                      purchased credits after validating
                                      payment

  `customer.subscription.created`     Store subscription reference

  `customer.subscription.updated`     Update entitlement status

  `customer.subscription.deleted`     Update subscription status

  `invoice.created`                   Link invoice to billing period

  `invoice.finalized`                 Make invoice available in dashboard

  `invoice.paid`                      Mark invoice paid

  `invoice.payment_failed`            Notify customer and update payment
                                      status

  `credit_grant.created`              Update credit entitlement view, if
                                      supported

  `credit_grant.updated`              Synchronize credit status, if
                                      supported
  -----------------------------------------------------------------------

Webhook processing must verify Stripe signatures, store event IDs, and
reject duplicate processing.

### 8.5 Stripe invoice presentation

The invoice should show:

-   Monthly minimum commitment.
-   Standard expert minutes.
-   Emergency expert minutes.
-   Credit deductions or applicable credit adjustments.
-   Overage charges.
-   Taxes, where applicable.
-   Final amount payable.

A supplementary session report should list:

  Session   Rig       Duration Rate type      Charge
  --------- ------- ---------- ----------- ---------
  RR-001    Rig A       13 min Standard      \$19.50
  RR-002    Rig B       20 min Emergency     \$60.00
  RR-003    Rig A       10 min Standard      \$15.00

This report can be linked from the invoice or included as a downloadable
PDF attachment.

### 8.6 Stripe integration constraints

The uploaded competition document says to build around capabilities
accessible to Indian Stripe accounts and to use test cards for the
end-to-end demo. It explicitly identifies some newer products as
unavailable or restricted for Indian accounts.

Therefore:

-   Use Stripe test mode.
-   Do not depend on Stripe Treasury, Issuing for agents or stablecoin
    payments.
-   Do not depend on Link or unavailable Radar capabilities.
-   Verify Billing meter, credit grant and price configuration support
    in the actual hackathon account.
-   Keep the billing engine independent of any single Stripe product
    implementation.

## 9. Error handling and recovery

This application operates in environments with unreliable connectivity.
Error handling is a core requirement.

  -----------------------------------------------------------------------
  Failure                             Expected system behavior
  ----------------------------------- -----------------------------------
  Glasses lose internet connection    Display disconnected status;
                                      attempt reconnection

  Video stream fails                  Allow session recovery without
                                      duplicating billing

  Expert disconnects                  Pause billing after applying the
                                      defined grace policy

  Stripe API unavailable              Continue authoritative local usage
                                      recording; retry Stripe submission

  Stripe webhook delayed              Maintain pending
                                      payment/subscription status until
                                      verified

  Duplicate webhook                   Ignore already processed event

  Invalid QR code                     Reject pairing and display error

  Expired QR code                     Require new pairing code

  Customer has no subscription or     Block new session
  credits                             

  Credits reach zero mid-session      Continue session and record overage

  Invalid emergency permission        Reject flag request and audit the
                                      attempt

  Backend session timeout             Recover from persisted session
                                      state

  Duplicate session-ending request    Return existing finalized result
  -----------------------------------------------------------------------

### 9.1 Network recovery

A session should not be finalized merely because a client disconnects.

Use server-side heartbeats and connection-state tracking.

Proposed rules:

-   Heartbeat every 10 seconds.
-   Mark the connection degraded after missed heartbeats.
-   Apply the two-minute grace period.
-   Resume the existing session if the expert reconnects within grace.
-   Finalize according to the disconnect policy if the grace period
    expires.

### 9.2 Billing recovery

Stripe outages must never result in lost usage.

The system should:

1.  Persist usage segments locally.
2.  Mark them as pending submission.
3.  Retry with exponential backoff.
4.  Use stable idempotency identifiers.
5.  Reconcile submitted meter events against the session ledger.
6.  Alert administrators if reconciliation fails.

### 9.3 Security

-   HTTPS for all APIs.
-   Firebase authentication.
-   Role-based access control.
-   Short-lived LiveKit access tokens.
-   Server-side Stripe secret keys only.
-   Stripe webhook signature verification.
-   Hashed, short-lived pairing codes.
-   Customer-level data isolation.
-   Audit logging for billing changes.
-   Restricted access to recorded media, if recording is enabled.

The demo should not store video recordings by default. Live streams
should not be retained unless explicitly enabled with customer consent.

## 10. Testing plan

The testing strategy must validate both the remote assistance workflow
and the financial correctness of the platform.

### 10.1 Unit testing

  Test                         Expected result
  ---------------------------- ------------------------------------------
  Standard rate calculation    Correct amount
  Emergency rate calculation   Correct premium amount
  UTC window transition        Rate switches at correct instant
  Emergency authorization      Only permitted roles can flag
  Session rounding             No double rounding
  Credit consumption           Correct credits deducted
  Overage calculation          Excess usage correctly recorded
  Monthly minimum              Minimum correctly enforced
  Session duration             Server-side calculation is authoritative
  Duplicate usage submission   No duplicate charges

### 10.2 Integration testing

Test the following integrations:

-   Firebase authentication.
-   QR pairing.
-   LiveKit video/audio streaming.
-   Session state synchronization.
-   Stripe Checkout.
-   Stripe subscription activation.
-   Stripe credit grants.
-   Stripe meter event submission.
-   Stripe invoice generation.
-   Stripe webhook processing.

### 10.3 End-to-end testing

#### Scenario 1: New customer subscription

-   Create customer.
-   Subscribe to Professional.
-   Complete Checkout with a test card.
-   Verify subscription activation.
-   Verify customer can access the platform.

Expected: Pass.

#### Scenario 2: Standard consultation

-   Pair glasses to a rig.
-   Start session.
-   Expert joins.
-   Verify video and audio.
-   Verify timer and live cost.
-   End session.
-   Verify usage submission.

Expected: Pass.

#### Scenario 3: Emergency consultation

-   Start standard session.
-   Trigger after-hours transition or authorized emergency flag.
-   Verify rate change.
-   Verify separate billing segments.
-   Verify invoice breakdown.

Expected: Pass.

#### Scenario 4: Prepaid credits exhausted

-   Purchase 100-minute pack.
-   Start session.
-   Consume remaining credits.
-   Continue consultation.
-   Verify session does not terminate.
-   Verify overage is recorded.

Expected: Pass.

#### Scenario 5: Monthly invoicing

-   Generate standard and emergency usage.
-   Process credit consumption.
-   Generate invoice.
-   Verify minimum commitment.
-   Pay using test card.
-   Verify invoice-paid webhook.

Expected: Pass.

### 10.4 Important edge cases

The team should explicitly test:

1.  Session crosses midnight UTC.
2.  Session crosses into after-hours.
3.  Session starts in emergency hours and ends in standard hours.
4.  Emergency flag is applied halfway through a consultation.
5.  Expert disconnects and reconnects.
6.  Technician loses network connectivity.
7.  Two experts attempt to join the same session.
8.  Customer subscription expires during an active session.
9.  Prepaid credits expire.
10. Stripe receives duplicate usage events.
11. Invoice payment fails.
12. Stripe webhook arrives out of order.
13. Session-ending request is sent twice.

## 11. Hackathon demo requirements

The demo should tell a business story, not just demonstrate technical
functionality.

### Suggested demo scenario

**Customer:** Offshore drilling contractor in Nairobi, Kenya.

**Service provider:** Indian engineering support company.

**Rig technician:** Located on the offshore rig, wearing smart glasses.

**Remote expert:** Engineer in Chennai, India.

### Demo sequence

1.  **Customer purchases a plan:** Show three subscription options.
    Select Professional. Complete Stripe Checkout with a test card.
2.  **Customer configures the rig:** Open the admin console, create an
    oil rig and display its QR code.
3.  **Technician pairs glasses:** Scan the QR code and show successful
    device registration.
4.  **Technician requests assistance:** Start a consultation. Show the
    expert accepting the request and the live camera feed.
5.  **Billing starts:** Show the live timer, standard rate and estimated
    cost on the glasses and expert dashboard.
6.  **Emergency pricing activates:** Trigger an emergency during normal
    hours using an authorized account. Show the rate change and separate
    billing segment.
7.  **Credits run out:** Simulate exhausted prepaid credits. Show that
    the consultation continues and overage accumulates.
8.  **Consultation ends:** Show final usage calculations and the session
    report.
9.  **Stripe invoice generated:** Open Stripe's dashboard and show
    subscription charges, metered usage, credits and the invoice.
10. **Customer pays:** Complete payment using a Stripe test card and
    show the webhook updating the invoice status in RemoteRig Expert.

### What judges should see

  -----------------------------------------------------------------------
  Judging criterion                   What we demonstrate
  ----------------------------------- -----------------------------------
  Originality                         Industrial remote assistance
                                      through smart glasses

  Real-world customer                 International oil rig contractors

  Stripe depth                        Checkout, Billing, meters, credits,
                                      invoicing, webhooks

  Working product                     Real video session and billing
                                      calculation

  Trust mechanism                     Authorization, immutable usage
                                      records, no mid-session cutoff

  End-to-end payment                  Test card payment and successful
                                      webhook
  -----------------------------------------------------------------------

These directly address the competition's stated judging criteria.

## 12. Implementation priorities

For the hackathon, avoid building a complete industrial platform. Build
a convincing end-to-end vertical slice.

  Priority   Feature                             Requirement
  ---------- ----------------------------------- -------------
  P0         Customer onboarding                 Working
  P0         Stripe Checkout                     Working
  P0         Subscription eligibility            Working
  P0         QR pairing                          Working
  P0         Live video/audio                    Working
  P0         Session timer                       Working
  P0         Standard/emergency rates            Working
  P0         Usage ledger                        Working
  P0         Credit and overage calculation      Working
  P0         Stripe meter events                 Working
  P0         Invoice generation                  Working
  P0         Webhook processing                  Working
  P1         Customer-configurable permissions   Working
  P1         Session history                     Working
  P1         Session-level invoice report        Working
  P1         Reconnection handling               Working
  P2         Multiple physical rigs              Simulated
  P2         Real smart glasses hardware         Optional
  P2         AI-assisted troubleshooting         Future
  P2         Machine telemetry integration       Future
  P2         Spare-parts ordering                Future

### Suggested development sequence

``` mermaid
flowchart TD
    A["1. Stripe Products and Billing"] --> B["2. Customer and Rig Management"]
    B --> C["3. QR Pairing"]
    C --> D["4. Live Video Integration"]
    D --> E["5. Session Lifecycle"]
    E --> F["6. Billing Engine and Credits"]
    F --> G["7. Stripe Meter Events"]
    G --> H["8. Invoicing and Webhooks"]
    H --> I["9. End-to-End Demo"]
```

I recommend building and testing the billing engine before polishing the
glasses interface. Billing correctness is the main technical
differentiator.

## 13. Assumptions and decisions still requiring confirmation

These are important because we have not explicitly finalized every
commercial and technical detail.

  -----------------------------------------------------------------------
  Area                    Current specification   Status
  ----------------------- ----------------------- -----------------------
  Supported equipment     Remote oil rigs         Confirmed

  Paying customer         International rig       Recommended business
                          operator / contractor   model

  Indian engineering team Service provider        Recommended business
                                                  model

  Emergency pricing       Hybrid                  Confirmed

  After-hours clock       Fixed UTC window        Confirmed

  Emergency authorization Customer-configurable   Confirmed
                          roles                   

  Video architecture      Glasses/phone to expert Confirmed
                          web viewer              

  Rig-side application    Native glasses app      Confirmed

  Mobile framework        React Native            Proposed

  Device pairing          QR code from web        Confirmed
                          console                 

  Session eligibility     Active subscription OR  Confirmed
                          positive prepaid        
                          balance                 

  Credit exhaustion       Continue and bill       Confirmed
                          overage                 

  Connected-time pricing  Expert-connected time   Proposed

  Grace period            Two minutes             Proposed

  Billing rounding        Whole-minute rounding   Proposed

  Pricing plans           Three proposed tiers    Proposed

  Monthly minimum         Greater of minimum or   Proposed
  calculation             net usage               

  Prepaid expiry          90 days                 Proposed

  Video SDK               LiveKit                 Proposed

  Backend/database        Node.js and Firestore   Proposed
  -----------------------------------------------------------------------

### Important commercial and technical questions to resolve before production

1.  Should the monthly minimum include a number of standard minutes or
    be purely a minimum spend commitment?
2.  Should emergency minutes consume prepaid credits at the emergency
    rate, or should emergency usage always be invoiced separately?
3.  Should a customer-configured emergency flag require supervisor
    approval before the higher rate is applied?
4.  Should the two-minute reconnection grace period be cumulative or
    reset after every successful reconnection?
5.  Which actual smart glasses hardware and operating system will be
    used?
6.  What are the final after-hours UTC boundaries?
7.  What should happen to unused subscription-included credits at
    renewal?
8.  Which Stripe credit and metered billing features are enabled on the
    hackathon account?

For the hackathon, use the proposed defaults in this specification and
keep these settings configurable.

## 14. Definition of done

The MVP is considered complete when all the following are demonstrated:

-   [ ] An international contractor can subscribe using Stripe Checkout.
-   [ ] The customer can create an oil rig and generate a pairing QR
    code.
-   [ ] A native app can pair with the rig.
-   [ ] A technician can start a remote assistance session.
-   [ ] An Indian engineer can join through a web browser.
-   [ ] Live video and audio work.
-   [ ] The session timer starts only when the expert joins.
-   [ ] The cost display updates during the consultation.
-   [ ] Emergency pricing activates automatically or through an
    authorized flag.
-   [ ] The platform records separate standard and emergency usage.
-   [ ] Prepaid credits are consumed correctly.
-   [ ] Usage continues when credits reach zero.
-   [ ] Overage is recorded for the next invoice.
-   [ ] Stripe receives the metered usage.
-   [ ] An invoice is generated with supporting session details.
-   [ ] A test card successfully pays the invoice.
-   [ ] A Stripe webhook updates the application.
-   [ ] Duplicate events cannot generate duplicate charges.

## 15. Product vision beyond the hackathon

RemoteRig Expert can eventually become a broader industrial remote
operations platform.

Potential extensions:

-   AI-assisted troubleshooting based on live video.
-   Automatic machine fault identification.
-   Machine telemetry integration.
-   Predictive maintenance subscriptions.
-   Spare-parts identification and ordering.
-   Remote expert scheduling.
-   Multi-rig fleet management.
-   Expert availability and SLA plans.
-   Automated maintenance reports.
-   Digital records of completed repairs.

These are future product opportunities, not MVP dependencies.

## 16. Final product positioning

# RemoteRig Expert

**The remote engineering support platform for offshore operations.**

**Connect. Diagnose. Resolve. Pay for actual expert time.**

RemoteRig Expert connects offshore technicians to specialist engineers
in India through smart glasses, while Stripe powers a sophisticated
usage-based billing model that accounts for standard support,
emergencies, prepaid credits and monthly commitments.

**My recommendation for the competition:** Make the billing experience
the hero of the demo. A functioning video call is expected; a
transparent, auditable billing system that dynamically handles emergency
pricing, prepaid credits, minimum commitments and overages is what makes
this concept stand out.

The uploaded Problems to Build document also identifies machine
monitoring and spare-parts ordering as relevant industrial problems. Our
concept extends that industrial customer relationship into live remote
expert assistance.
