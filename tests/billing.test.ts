import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { canRoleAccessRoute } from "@/lib/auth/rbac";
import { calculateSessionPricing } from "@/lib/billing/pricing-engine";
import { buildInvoiceBreakup } from "@/lib/billing/invoice-reconciler";
import {
  BillingAddressInputSchema,
  CreateCreditsCheckoutInputSchema,
  DEVICE_PLAN_CATALOG,
  PairDeviceInputSchema,
  getCrossBorderTaxTreatment,
  type BillingSegment,
  type Device,
  type DeviceHoursSummary,
  type Rig,
  type SessionRecord,
} from "@/lib/domain/contracts";
import {
  devCreateRig,
  devCreatePairingToken,
  devCreateTenantUser,
  devGrantDeviceHoursBucket,
  devHasProcessedStripeEvent,
  devMarkStripeEventProcessed,
  devPairDeviceWithToken,
  devRegisterCustomerAndAdmin,
  devRolloverAndRenewDeviceMonthlyPlan,
} from "@/lib/dev/local-store";

test("RBAC restricts /billing strictly to customer_billing_admin and platform_admin", () => {
  assert.equal(canRoleAccessRoute("customer_billing_admin", "/billing"), true);
  assert.equal(canRoleAccessRoute("platform_admin", "/billing"), true);
  assert.equal(canRoleAccessRoute("technician", "/billing"), false);
  assert.equal(canRoleAccessRoute("rig_supervisor", "/billing"), false);
  assert.equal(canRoleAccessRoute("remote_expert", "/billing"), false);
});

test("Pricing engine calculates standard + emergency@2x across UTC boundary without overlap", () => {
  // 17:54:30 UTC -> 18:05:10 UTC (5m30s std = 6 min @ 1x, 5m10s emg = 6 min @ 2x)
  const result = calculateSessionPricing({
    intervals: [
      {
        startTimeIso: "2026-12-05T17:54:30.000Z",
        endTimeIso: "2026-12-05T18:05:10.000Z",
      },
    ],
    config: {
      afterHoursUtcStart: "18:00",
      afterHoursUtcEnd: "05:59",
      standardRatePerMinuteCents: 125,
      emergencyRatePerMinuteCents: 250,
      currency: "USD",
    },
    manualEmergencyActivatedAtIso: null,
    referenceNowIso: "2026-12-05T18:05:10.000Z",
    isFinalized: true,
  });

  assert.equal(result.standardBillableMinutes, 6);
  assert.equal(result.emergencyBillableMinutes, 6);
  assert.equal(result.totalCreditMinutesRequired, 6 + 6 * 2);
  assert.equal(result.totalBillableMinutes, 12);
});

test("Invoice breakup reconciles sessions and prevents double-charging when covered by credits", () => {
  const device: Device = {
    deviceId: "dev_test_1",
    customerId: "cust_1",
    rigId: "rig_1",
    deviceType: "smart_glasses",
    deviceLabel: "RealWear 520",
    cameraAngle: "Primary Helmet POV",
    pairingStatus: "paired",
    planTier: "pack_10h",
    subscriptionStatus: "active",
    lastConnectedAt: "2026-12-05T10:00:00.000Z",
    createdAt: "2026-12-05T08:00:00.000Z",
  };
  const rig: Rig = {
    rigId: "rig_1",
    customerId: "cust_1",
    rigName: "BRENT ALPHA",
    location: "North Sea, UK",
    deviceIds: ["dev_test_1"],
    status: "paired",
    createdAt: "2026-12-05T08:00:00.000Z",
  };
  const summary: DeviceHoursSummary = {
    deviceId: "dev_test_1",
    planMinutesRemaining: 575,
    rolloverMinutesRemaining: 0,
    extraCreditMinutesRemaining: 180,
    totalMinutesRemaining: 755,
    pendingOverageMinutes: 0,
    planTier: "pack_10h",
    subscriptionStatus: "active",
  };
  const session: SessionRecord = {
    sessionId: "sess_1",
    customerId: "cust_1",
    companyName: "Shell",
    rigId: "rig_1",
    rigName: "BRENT ALPHA",
    location: "North Sea, UK",
    deviceId: "dev_test_1",
    deviceLabel: "RealWear 520",
    cameraAngle: "Primary Helmet POV",
    technicianId: "usr_t",
    technicianName: "Samuel",
    expertId: "usr_e",
    expertName: "Arjun",
    issueSummary: "Valve check",
    livekitRoomName: "room_1",
    status: "Finalized",
    requestedAt: "2026-12-05T09:00:00.000Z",
    acceptedAt: "2026-12-05T09:00:05.000Z",
    technicianJoinedAt: "2026-12-05T09:00:10.000Z",
    expertJoinedAt: "2026-12-05T09:00:15.000Z",
    lastTechnicianHeartbeatAt: null,
    lastExpertHeartbeatAt: null,
    reconnectingSince: null,
    emergencyActivatedAt: "2026-12-05T09:12:20.000Z",
    emergencyReason: "Pressure spike",
    emergencyAuthorizedBy: "David",
    endedAt: "2026-12-05T09:17:30.000Z",
    finalizedAt: "2026-12-05T09:17:30.000Z",
    cancelledAt: null,
    failureReason: null,
    rating: null,
    totalBillableSeconds: 1050,
    billableMinutes: 19,
    planMinutesUsed: 25,
    extraCreditMinutesUsed: 0,
    overageMinutes: 0,
    overageCostCents: 0,
    totalCostCents: 0,
    currency: "USD",
  };
  const segments: BillingSegment[] = [
    {
      segmentId: "seg_1",
      sessionId: "sess_1",
      customerId: "cust_1",
      startTime: "2026-12-05T09:00:00.000Z",
      endTime: "2026-12-05T09:12:20.000Z",
      rateType: "standard",
      ratePerMinuteCents: 125,
      durationSeconds: 740,
      billableMinutes: 13,
      amountCents: 1625,
      currency: "USD",
    },
    {
      segmentId: "seg_2",
      sessionId: "sess_1",
      customerId: "cust_1",
      startTime: "2026-12-05T09:12:20.000Z",
      endTime: "2026-12-05T09:17:30.000Z",
      rateType: "emergency",
      ratePerMinuteCents: 250,
      durationSeconds: 310,
      billableMinutes: 6,
      amountCents: 1500,
      currency: "USD",
    },
  ];

  const breakup = buildInvoiceBreakup({
    isUpcomingPreview: true,
    periodStartIso: "2026-12-01T00:00:00.000Z",
    periodEndIso: "2026-12-31T23:59:59.000Z",
    currency: "USD",
    customerCountry: "GB",
    taxIdValue: "GB123456789",
    devices: [{ device, rig, summary }],
    sessions: [session],
    segments,
  });

  // Base 10h plan ($699.00 = 69900 cents) + 0 overage + 20% UK VAT (13980 cents) = 83880 cents
  assert.equal(breakup.baseSubscriptionSubtotalCents, DEVICE_PLAN_CATALOG.pack_10h.monthlyPriceCents);
  assert.equal(breakup.overageChargesCents, 0);
  assert.equal(breakup.includedPlanMinutesApplied, 25);
  assert.equal(breakup.taxCents, 13980);
  assert.equal(breakup.totalPayableCents, 83880);
  assert.equal(breakup.sessionLines.length, 1);
  assert.equal(breakup.sessionLines[0]?.rateWindow, "Mixed");
});

test("Cross-border tax rules & input validation schemas enforce valid tax and cart fields", () => {
  const uk = getCrossBorderTaxTreatment("GB");
  assert.equal(uk.taxLabel, "UK VAT");
  assert.equal(uk.percentage, 20);

  const india = getCrossBorderTaxTreatment("IN");
  assert.equal(india.taxLabel, "India GST");
  assert.equal(india.percentage, 18);

  const badAddr = BillingAddressInputSchema.safeParse({
    name: "Test",
    line1: "1 Main",
    city: "NYC",
    postalCode: "10001",
    country: "USA",
  });
  assert.equal(badAddr.success, false);

  const emptyCart = CreateCreditsCheckoutInputSchema.safeParse({
    deviceId: "dev_123",
    items: [],
  });
  assert.equal(emptyCart.success, false);
});

test("Monthly renewal carries forward unused plan minutes for 90 days idempotently and tracks webhook event IDs", () => {
  const uniqueEmail = `test_${Date.now()}@offshore.local`;
  const { customer, user } = devRegisterCustomerAndAdmin({
    email: uniqueEmail,
    password: "password123",
    name: "Admin Test",
    companyName: "TestRig Co",
    country: "GB",
  });

  const rig = devCreateRig({
    customerId: customer.customerId,
    rigName: "TEST RIG",
    location: "North Sea, UK",
  });
  const tok = devCreatePairingToken({
    customerId: customer.customerId,
    rigId: rig.rigId,
    actorUserId: user.userId,
    ttlSeconds: 300,
  });
  const tech = devCreateTenantUser({
    customerId: customer.customerId,
    name: "Tech One",
    email: `tech_${Date.now()}@offshore.local`,
    password: "password123",
    role: "technician",
  });
  const paired = devPairDeviceWithToken({
    rawToken: tok.rawToken,
    actorCustomerId: customer.customerId,
    actorUserId: tech.userId,
    deviceType: "mobile_web",
  });

  devGrantDeviceHoursBucket({
    customerId: customer.customerId,
    deviceId: paired.device.deviceId,
    source: "plan_monthly",
    minutes: 600,
    amountCents: 69900,
    currency: "USD",
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    referenceId: `cs_init_${Date.now()}`,
    note: "Initial 10h plan",
    planTier: "pack_10h",
    subscriptionStatus: "active",
  });

  const invoiceId = `in_renew_${Date.now()}`;
  const afterRenew = devRolloverAndRenewDeviceMonthlyPlan({
    customerId: customer.customerId,
    deviceId: paired.device.deviceId,
    planTier: "pack_10h",
    invoiceId,
    amountCents: 69900,
    currency: "USD",
    monthlyPeriodEndIso: new Date(Date.now() + 61 * 86_400_000).toISOString(),
    rolloverExpiryDays: 90,
  });

  // 600 rollover + 600 new plan = 1200 plan minutes!
  assert.equal(afterRenew.rolloverMinutesRemaining, 600);
  assert.equal(afterRenew.planMinutesRemaining, 1200);

  // Idempotent re-run with same invoiceId must NOT grant a second 600 minutes
  const secondRun = devRolloverAndRenewDeviceMonthlyPlan({
    customerId: customer.customerId,
    deviceId: paired.device.deviceId,
    planTier: "pack_10h",
    invoiceId,
    amountCents: 69900,
    currency: "USD",
    monthlyPeriodEndIso: new Date(Date.now() + 61 * 86_400_000).toISOString(),
    rolloverExpiryDays: 90,
  });
  assert.equal(secondRun.planMinutesRemaining, 1200);

  const evtId = `evt_${Date.now()}`;
  assert.equal(devHasProcessedStripeEvent(evtId), false);
  devMarkStripeEventProcessed({
    eventId: evtId,
    type: "invoice.paid",
    customerId: customer.customerId,
  });
  assert.equal(devHasProcessedStripeEvent(evtId), true);

  // Clean up ephemeral test entries from local dev store
  const storePath = path.join(process.cwd(), ".dev-data", "store.json");
  if (fs.existsSync(storePath)) {
    const raw = JSON.parse(fs.readFileSync(storePath, "utf-8"));
    delete raw.customers?.[customer.customerId];
    delete raw.users?.[user.userId];
    delete raw.users?.[tech.userId];
    delete raw.rigs?.[rig.rigId];
    delete raw.devices?.[paired.device.deviceId];
    if (raw.pairingTokens) {
      for (const k of Object.keys(raw.pairingTokens)) {
        if (raw.pairingTokens[k]?.customerId === customer.customerId) {
          delete raw.pairingTokens[k];
        }
      }
    }
    if (raw.creditBuckets) {
      for (const k of Object.keys(raw.creditBuckets)) {
        if (raw.creditBuckets[k]?.customerId === customer.customerId) {
          delete raw.creditBuckets[k];
        }
      }
    }
    if (Array.isArray(raw.creditLedger)) {
      raw.creditLedger = raw.creditLedger.filter(
        (e: { customerId: string }) => e.customerId !== customer.customerId
      );
    }
    delete raw.stripeEvents?.[evtId];
    fs.writeFileSync(storePath, JSON.stringify(raw, null, 2), "utf-8");
  }
});

test("Signed RRP pairing tokens verify cleanly across serverless instances and block replays", () => {
  const unique = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const { customer, user } = devRegisterCustomerAndAdmin({
    email: `qr-admin-${unique}@test-rig.local`,
    password: "password1234",
    name: "QR Admin",
    companyName: "QR Co",
    country: "United Kingdom",
  });
  const tech = devCreateTenantUser({
    customerId: customer.customerId,
    name: "QR Tech",
    email: `qr-tech-${unique}@test-rig.local`,
    password: "password1234",
    role: "technician",
  });
  const rig = devCreateRig({
    customerId: customer.customerId,
    rigName: `RIG-QR-${unique}`,
    location: "North Sea, UK",
  });
  const token = devCreatePairingToken({
    customerId: customer.customerId,
    rigId: rig.rigId,
    actorUserId: user.userId,
    ttlSeconds: 300,
  });

  // Simulate another serverless lambda instance by removing token & rig from disk store
  const storePath = path.join(process.cwd(), ".dev-data", "store.json");
  const snapshot = JSON.parse(fs.readFileSync(storePath, "utf-8"));
  for (const k of Object.keys(snapshot.pairingTokens ?? {})) {
    if (snapshot.pairingTokens[k]?.customerId === customer.customerId) {
      delete snapshot.pairingTokens[k];
    }
  }
  delete snapshot.rigs?.[rig.rigId];
  fs.writeFileSync(storePath, JSON.stringify(snapshot, null, 2), "utf-8");

  const parsedInput = PairDeviceInputSchema.safeParse({
    pairingCode: `https://remote-rig.vercel.app/rig?code=${encodeURIComponent(token.rawToken)}`,
    deviceType: "mobile_web",
  });
  assert.equal(parsedInput.success, true);

  const paired = devPairDeviceWithToken({
    rawToken: token.rawToken,
    actorCustomerId: customer.customerId,
    actorUserId: tech.userId,
    deviceType: "mobile_web",
    deviceLabel: "Mobile Field Camera",
    cameraAngle: "Primary Helmet POV",
  });
  assert.equal(paired.rig.rigId, rig.rigId);
  assert.equal(paired.device.pairingStatus, "paired");

  assert.throws(
    () =>
      devPairDeviceWithToken({
        rawToken: token.rawToken,
        actorCustomerId: customer.customerId,
        actorUserId: tech.userId,
        deviceType: "mobile_web",
      }),
    /PAIR_TOKEN_ALREADY_USED/
  );

  const clean = JSON.parse(fs.readFileSync(storePath, "utf-8"));
  delete clean.customers?.[customer.customerId];
  delete clean.users?.[user.userId];
  delete clean.users?.[tech.userId];
  delete clean.rigs?.[rig.rigId];
  delete clean.devices?.[paired.device.deviceId];
  for (const k of Object.keys(clean.pairingTokens ?? {})) {
    if (clean.pairingTokens[k]?.customerId === customer.customerId) {
      delete clean.pairingTokens[k];
    }
  }
  fs.writeFileSync(storePath, JSON.stringify(clean, null, 2), "utf-8");
});
