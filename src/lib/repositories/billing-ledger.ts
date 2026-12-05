import crypto from "crypto";
import { canActorAccessRig } from "@/lib/auth/rig-scope";
import { type AuthContext } from "@/lib/auth/server";
import {
  type BillingSegment,
  type CreditBucket,
  type CreditLedgerEntry,
  type Device,
  type DeviceHoursSummary,
  type DevicePlanTier,
  type HourTopupRequest,
  type Rig,
  type SessionRecord,
  type SyncedInvoiceRecord,
  DEVICE_PLAN_CATALOG,
} from "@/lib/domain/contracts";
import {
  devCreateHourTopupRequest,
  devFulfillHourTopupRequest,
  devGetDeviceHoursSummary,
  devGetSyncedInvoiceById,
  devGrantDeviceHoursBucket,
  devHasProcessedStripeEvent,
  devListCreditLedger,
  devListCustomerDeviceSummaries,
  devListHourTopupRequests,
  devListSessionsAndSegmentsForCustomer,
  devListSyncedInvoices,
  devMarkStripeEventProcessed,
  devReviewHourTopupRequest,
  devRolloverAndRenewDeviceMonthlyPlan,
  devUpdateDeviceSubscriptionState,
  devUpsertSyncedInvoice,
  isLocalDevAdapterActive,
  withDevRead,
  withDevWrite,
} from "@/lib/dev/local-store";
import { getAdminFirestore } from "@/lib/firebase/admin";

const BUCKETS_COL = "creditBuckets";
const LEDGER_COL = "creditLedger";
const DEVICES_COL = "devices";
const RIGS_COL = "rigs";
const TOPUP_COL = "topupRequests";

export class BillingLedgerError extends Error {
  constructor(
    public readonly code:
      | "DEVICE_NOT_FOUND"
      | "RIG_NOT_FOUND"
      | "TOPUP_REQUEST_NOT_FOUND"
      | "FORBIDDEN",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "BillingLedgerError";
  }
}

export async function getDeviceHoursSummary(
  customerId: string,
  deviceId: string
): Promise<DeviceHoursSummary> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetDeviceHoursSummary(customerId, deviceId));
  }

  const db = getAdminFirestore();
  const [devSnap, bucketsSnap, overageSnap] = await Promise.all([
    db.collection(DEVICES_COL).doc(deviceId).get(),
    db
      .collection(BUCKETS_COL)
      .where("customerId", "==", customerId)
      .where("deviceId", "==", deviceId)
      .get(),
    db
      .collection(LEDGER_COL)
      .where("customerId", "==", customerId)
      .where("deviceId", "==", deviceId)
      .where("transactionType", "==", "overage")
      .get(),
  ]);

  const device = devSnap.exists ? (devSnap.data() as Device) : undefined;
  const nowMs = Date.now();
  let planMinutesRemaining = 0;
  let rolloverMinutesRemaining = 0;
  let extraCreditMinutesRemaining = 0;

  for (const doc of bucketsSnap.docs) {
    const b = doc.data() as CreditBucket;
    if (b.remainingMinutes <= 0) continue;
    if (b.expiresAt && Date.parse(b.expiresAt) <= nowMs) continue;
    if (b.source === "plan_monthly") planMinutesRemaining += b.remainingMinutes;
    else if (b.source === "plan_rollover") rolloverMinutesRemaining += b.remainingMinutes;
    else if (b.source === "extra_credit") extraCreditMinutesRemaining += b.remainingMinutes;
  }

  const pendingOverageMinutes = overageSnap.docs.reduce(
    (sum, d) => sum + ((d.data() as CreditLedgerEntry).minutes || 0),
    0
  );

  const totalPlan = planMinutesRemaining + rolloverMinutesRemaining;
  return {
    deviceId,
    planMinutesRemaining: totalPlan,
    rolloverMinutesRemaining,
    extraCreditMinutesRemaining,
    totalMinutesRemaining: totalPlan + extraCreditMinutesRemaining,
    pendingOverageMinutes,
    planTier: device?.planTier ?? null,
    subscriptionStatus: device?.subscriptionStatus ?? "unsubscribed",
  };
}

export async function listCustomerDeviceSummaries(customerId: string): Promise<
  Array<{
    device: Device;
    rig: Rig | null;
    summary: DeviceHoursSummary;
  }>
> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListCustomerDeviceSummaries(customerId));
  }

  const db = getAdminFirestore();
  const [devsSnap, rigsSnap] = await Promise.all([
    db
      .collection(DEVICES_COL)
      .where("customerId", "==", customerId)
      .where("pairingStatus", "==", "paired")
      .get(),
    db.collection(RIGS_COL).where("customerId", "==", customerId).get(),
  ]);

  const rigMap = new Map<string, Rig>();
  for (const doc of rigsSnap.docs) {
    const r = doc.data() as Rig;
    rigMap.set(r.rigId, r);
  }

  const devices = devsSnap.docs
    .map((d) => d.data() as Device)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return Promise.all(
    devices.map(async (device) => ({
      device,
      rig: rigMap.get(device.rigId) ?? null,
      summary: await getDeviceHoursSummary(customerId, device.deviceId),
    }))
  );
}

export async function listCreditLedgerForCustomer(
  customerId: string,
  deviceId?: string
): Promise<CreditLedgerEntry[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListCreditLedger(customerId, deviceId));
  }

  const db = getAdminFirestore();
  const snap = await db
    .collection(LEDGER_COL)
    .where("customerId", "==", customerId)
    .get();

  return snap.docs
    .map((d) => d.data() as CreditLedgerEntry)
    .filter((e) => !deviceId || e.deviceId === deviceId)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function grantDeviceHoursBucket(params: {
  customerId: string;
  deviceId: string;
  source: "plan_monthly" | "plan_rollover" | "extra_credit";
  minutes: number;
  amountCents: number;
  currency: string;
  expiresAt: string | null;
  referenceId: string;
  note: string;
  planTier?: DevicePlanTier;
  subscriptionStatus?: "active" | "trialing";
  stripeSubscriptionId?: string;
}): Promise<{ bucket: CreditBucket; summary: DeviceHoursSummary }> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devGrantDeviceHoursBucket(params));
  }

  const db = getAdminFirestore();
  const devRef = db.collection(DEVICES_COL).doc(params.deviceId);

  const bucket = await db.runTransaction(async (tx) => {
    const devSnap = await tx.get(devRef);
    if (!devSnap.exists) throw new BillingLedgerError("DEVICE_NOT_FOUND", "Device not found.", 404);
    const device = devSnap.data() as Device;
    if (device.customerId !== params.customerId) {
      throw new BillingLedgerError("FORBIDDEN", "Cross-tenant access denied.", 403);
    }

    const existingSnap = await tx.get(
      db
        .collection(BUCKETS_COL)
        .where("customerId", "==", params.customerId)
        .where("deviceId", "==", params.deviceId)
        .where("referenceId", "==", params.referenceId)
    );
    if (!existingSnap.empty && existingSnap.docs[0]) {
      return existingSnap.docs[0].data() as CreditBucket;
    }

    const now = new Date().toISOString();
    const bucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const newBucket: CreditBucket = {
      bucketId,
      customerId: params.customerId,
      deviceId: params.deviceId,
      source: params.source,
      grantedMinutes: params.minutes,
      remainingMinutes: params.minutes,
      expiresAt: params.expiresAt,
      referenceId: params.referenceId,
      createdAt: now,
    };

    tx.set(db.collection(BUCKETS_COL).doc(bucketId), newBucket);

    if (params.planTier || params.subscriptionStatus || params.stripeSubscriptionId) {
      tx.update(devRef, {
        ...(params.planTier ? { planTier: params.planTier } : {}),
        ...(params.subscriptionStatus
          ? { subscriptionStatus: params.subscriptionStatus }
          : {}),
        ...(params.stripeSubscriptionId
          ? { stripeSubscriptionId: params.stripeSubscriptionId }
          : {}),
      });
    }

    const entryId = `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const entry: CreditLedgerEntry = {
      entryId,
      customerId: params.customerId,
      deviceId: params.deviceId,
      sessionId: null,
      transactionType: "grant",
      bucketSource: params.source,
      minutes: params.minutes,
      amountCents: params.amountCents,
      currency: params.currency,
      timestamp: now,
      referenceId: params.referenceId,
      note: params.note,
    };
    tx.set(db.collection(LEDGER_COL).doc(entryId), entry);
    return newBucket;
  });

  return {
    bucket,
    summary: await getDeviceHoursSummary(params.customerId, params.deviceId),
  };
}

export async function createHourTopupRequest(
  ctx: AuthContext,
  input: { rigId: string; deviceId: string; requestedHours: number; note: string }
): Promise<HourTopupRequest> {
  if (!canActorAccessRig(ctx, input.rigId)) {
    throw new BillingLedgerError(
      "FORBIDDEN",
      "Supervisors can only request hours for their assigned rig.",
      403
    );
  }
  if (isLocalDevAdapterActive()) {
    try {
      return await withDevWrite(() =>
        devCreateHourTopupRequest({
          customerId: ctx.customerId,
          rigId: input.rigId,
          deviceId: input.deviceId,
          requestedHours: input.requestedHours,
          note: input.note,
          requestedByUserId: ctx.uid,
          requestedByName: ctx.user.name,
        })
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "RIG_NOT_FOUND") {
        throw new BillingLedgerError("RIG_NOT_FOUND", "Rig not found.", 404);
      }
      if (msg === "DEVICE_NOT_FOUND") {
        throw new BillingLedgerError("DEVICE_NOT_FOUND", "Device not found.", 404);
      }
      throw err;
    }
  }

  const db = getAdminFirestore();
  const [rigSnap, devSnap] = await Promise.all([
    db.collection(RIGS_COL).doc(input.rigId).get(),
    db.collection(DEVICES_COL).doc(input.deviceId).get(),
  ]);

  const rig = rigSnap.data() as Rig | undefined;
  const device = devSnap.data() as Device | undefined;
  if (!rig || rig.customerId !== ctx.customerId) {
    throw new BillingLedgerError("RIG_NOT_FOUND", "Rig not found.", 404);
  }
  if (!device || device.customerId !== ctx.customerId || device.rigId !== rig.rigId) {
    throw new BillingLedgerError("DEVICE_NOT_FOUND", "Device not found.", 404);
  }

  const requestId = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const rec: HourTopupRequest = {
    requestId,
    customerId: ctx.customerId,
    rigId: rig.rigId,
    rigName: rig.rigName,
    deviceId: device.deviceId,
    deviceLabel: device.deviceLabel,
    cameraAngle: device.cameraAngle,
    requestedHours: input.requestedHours,
    note: input.note,
    status: "pending",
    requestedByUserId: ctx.uid,
    requestedByName: ctx.user.name,
    reviewedByUserId: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: new Date().toISOString(),
  };

  await db.collection(TOPUP_COL).doc(requestId).set(rec);
  return rec;
}

export async function listHourTopupRequests(
  customerId: string
): Promise<HourTopupRequest[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListHourTopupRequests(customerId));
  }

  const db = getAdminFirestore();
  const snap = await db
    .collection(TOPUP_COL)
    .where("customerId", "==", customerId)
    .get();

  return snap.docs
    .map((d) => d.data() as HourTopupRequest)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function reviewHourTopupRequest(
  ctx: AuthContext,
  requestId: string,
  action: "approve" | "reject"
): Promise<HourTopupRequest> {
  if (isLocalDevAdapterActive()) {
    try {
      return await withDevWrite(() =>
        devReviewHourTopupRequest({
          customerId: ctx.customerId,
          requestId,
          action,
          reviewedByUserId: ctx.uid,
          reviewedByName: ctx.user.name,
        })
      );
    } catch (err) {
      if (err instanceof Error && err.message === "TOPUP_REQUEST_NOT_FOUND") {
        throw new BillingLedgerError(
          "TOPUP_REQUEST_NOT_FOUND",
          "Top-up request not found.",
          404
        );
      }
      throw err;
    }
  }

  const db = getAdminFirestore();
  const ref = db.collection(TOPUP_COL).doc(requestId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new BillingLedgerError(
        "TOPUP_REQUEST_NOT_FOUND",
        "Top-up request not found.",
        404
      );
    }
    const rec = snap.data() as HourTopupRequest;
    if (rec.customerId !== ctx.customerId) {
      throw new BillingLedgerError("FORBIDDEN", "Cross-tenant access denied.", 403);
    }
    if (rec.status !== "pending") return rec;

    const updated: HourTopupRequest = {
      ...rec,
      status: action === "approve" ? "approved" : "rejected",
      reviewedByUserId: ctx.uid,
      reviewedByName: ctx.user.name,
      reviewedAt: new Date().toISOString(),
    };
    tx.set(ref, updated);
    return updated;
  });
}

export async function markTopupRequestFulfilled(
  customerId: string,
  requestId: string
): Promise<HourTopupRequest | null> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() =>
      devFulfillHourTopupRequest({ customerId, requestId })
    );
  }
  const db = getAdminFirestore();
  const ref = db.collection(TOPUP_COL).doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const rec = snap.data() as HourTopupRequest;
  if (rec.customerId !== customerId) return null;
  const updated: HourTopupRequest = {
    ...rec,
    status: "fulfilled",
    reviewedAt: rec.reviewedAt ?? new Date().toISOString(),
  };
  await ref.set(updated);
  return updated;
}

export async function updateDeviceSubscriptionState(
  customerId: string,
  deviceId: string,
  patch: {
    stripeSubscriptionId?: string | null;
    planTier?: DevicePlanTier | null;
    subscriptionStatus?: Device["subscriptionStatus"];
  }
): Promise<void> {
  if (isLocalDevAdapterActive()) {
    await withDevWrite(() =>
      devUpdateDeviceSubscriptionState(customerId, deviceId, patch)
    );
    return;
  }
  const db = getAdminFirestore();
  await db
    .collection(DEVICES_COL)
    .doc(deviceId)
    .update({
      ...(patch.stripeSubscriptionId !== undefined
        ? { stripeSubscriptionId: patch.stripeSubscriptionId }
        : {}),
      ...(patch.planTier !== undefined ? { planTier: patch.planTier } : {}),
      ...(patch.subscriptionStatus !== undefined
        ? { subscriptionStatus: patch.subscriptionStatus }
        : {}),
    });
}

export async function rolloverAndRenewDeviceMonthlyPlan(params: {
  customerId: string;
  deviceId: string;
  planTier: DevicePlanTier;
  invoiceId: string;
  amountCents: number;
  currency: string;
  monthlyPeriodEndIso: string;
  rolloverExpiryDays: number;
}): Promise<DeviceHoursSummary> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devRolloverAndRenewDeviceMonthlyPlan(params));
  }
  const db = getAdminFirestore();
  const existing = await db
    .collection(BUCKETS_COL)
    .where("customerId", "==", params.customerId)
    .where("deviceId", "==", params.deviceId)
    .where("referenceId", "==", params.invoiceId)
    .get();
  if (!existing.empty) {
    return getDeviceHoursSummary(params.customerId, params.deviceId);
  }

  const now = new Date().toISOString();
  const rolloverExpIso = new Date(
    Date.now() + params.rolloverExpiryDays * 86_400_000
  ).toISOString();

  const monthlySnap = await db
    .collection(BUCKETS_COL)
    .where("customerId", "==", params.customerId)
    .where("deviceId", "==", params.deviceId)
    .where("source", "==", "plan_monthly")
    .get();

  const batch = db.batch();
  for (const doc of monthlySnap.docs) {
    const b = doc.data() as CreditBucket;
    if (b.remainingMinutes <= 0) continue;
    batch.update(doc.ref, { remainingMinutes: 0 });
    const rollBucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    batch.set(db.collection(BUCKETS_COL).doc(rollBucketId), {
      bucketId: rollBucketId,
      customerId: params.customerId,
      deviceId: params.deviceId,
      source: "plan_rollover",
      grantedMinutes: b.remainingMinutes,
      remainingMinutes: b.remainingMinutes,
      expiresAt: rolloverExpIso,
      referenceId: `${params.invoiceId}_roll_${b.bucketId}`,
      createdAt: now,
    } satisfies CreditBucket);
    const ledId = `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    batch.set(db.collection(LEDGER_COL).doc(ledId), {
      entryId: ledId,
      customerId: params.customerId,
      deviceId: params.deviceId,
      sessionId: null,
      transactionType: "rollover",
      bucketSource: "plan_rollover",
      minutes: b.remainingMinutes,
      amountCents: 0,
      currency: params.currency,
      timestamp: now,
      referenceId: params.invoiceId,
      note: "Carried forward unused plan minutes (90d expiry)",
    } satisfies CreditLedgerEntry);
  }

  const plan = DEVICE_PLAN_CATALOG[params.planTier];
  const newBucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  batch.set(db.collection(BUCKETS_COL).doc(newBucketId), {
    bucketId: newBucketId,
    customerId: params.customerId,
    deviceId: params.deviceId,
    source: "plan_monthly",
    grantedMinutes: plan.includedMinutes,
    remainingMinutes: plan.includedMinutes,
    expiresAt: params.monthlyPeriodEndIso,
    referenceId: params.invoiceId,
    createdAt: now,
  } satisfies CreditBucket);

  const grantLedId = `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  batch.set(db.collection(LEDGER_COL).doc(grantLedId), {
    entryId: grantLedId,
    customerId: params.customerId,
    deviceId: params.deviceId,
    sessionId: null,
    transactionType: "grant",
    bucketSource: "plan_monthly",
    minutes: plan.includedMinutes,
    amountCents: params.amountCents,
    currency: params.currency,
    timestamp: now,
    referenceId: params.invoiceId,
    note: `Monthly plan renewal (${plan.name})`,
  } satisfies CreditLedgerEntry);

  batch.update(db.collection(DEVICES_COL).doc(params.deviceId), {
    planTier: params.planTier,
    subscriptionStatus: "active",
  });
  await batch.commit();
  return getDeviceHoursSummary(params.customerId, params.deviceId);
}

const STRIPE_EVENTS_COL = "stripeEvents";
const SYNCED_INVOICES_COL = "invoices";

export async function hasProcessedStripeEvent(eventId: string): Promise<boolean> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devHasProcessedStripeEvent(eventId));
  }
  const snap = await getAdminFirestore()
    .collection(STRIPE_EVENTS_COL)
    .doc(eventId)
    .get();
  return snap.exists;
}

export async function markStripeEventProcessed(params: {
  eventId: string;
  type: string;
  customerId?: string | null;
}): Promise<void> {
  if (isLocalDevAdapterActive()) {
    await withDevWrite(() => devMarkStripeEventProcessed(params));
    return;
  }
  await getAdminFirestore().collection(STRIPE_EVENTS_COL).doc(params.eventId).set({
    eventId: params.eventId,
    type: params.type,
    customerId: params.customerId ?? null,
    processedAt: new Date().toISOString(),
  });
}

export async function upsertSyncedInvoice(
  record: SyncedInvoiceRecord
): Promise<void> {
  if (isLocalDevAdapterActive()) {
    await withDevWrite(() => devUpsertSyncedInvoice(record));
    return;
  }
  await getAdminFirestore()
    .collection(SYNCED_INVOICES_COL)
    .doc(record.invoiceId)
    .set(record, { merge: true });
}

export async function listSyncedInvoices(
  customerId: string
): Promise<SyncedInvoiceRecord[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListSyncedInvoices(customerId));
  }
  const snap = await getAdminFirestore()
    .collection(SYNCED_INVOICES_COL)
    .where("customerId", "==", customerId)
    .get();
  return snap.docs
    .map((d) => d.data() as SyncedInvoiceRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getSyncedInvoiceById(
  customerId: string,
  invoiceId: string
): Promise<SyncedInvoiceRecord | null> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetSyncedInvoiceById(customerId, invoiceId));
  }
  const snap = await getAdminFirestore()
    .collection(SYNCED_INVOICES_COL)
    .doc(invoiceId)
    .get();
  if (!snap.exists) return null;
  const rec = snap.data() as SyncedInvoiceRecord;
  return rec.customerId === customerId ? rec : null;
}

export async function listCustomerSessionsAndSegments(
  customerId: string
): Promise<{ sessions: SessionRecord[]; segments: BillingSegment[] }> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() =>
      devListSessionsAndSegmentsForCustomer(customerId)
    );
  }
  const db = getAdminFirestore();
  const [sessSnap, segSnap] = await Promise.all([
    db.collection("sessions").where("customerId", "==", customerId).get(),
    db.collection("billingSegments").where("customerId", "==", customerId).get(),
  ]);
  return {
    sessions: sessSnap.docs
      .map((d) => d.data() as SessionRecord)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
    segments: segSnap.docs.map((d) => d.data() as BillingSegment),
  };
}
