import crypto from "crypto";
import { canActorAccessRig } from "@/lib/auth/rig-scope";
import { type AuthContext } from "@/lib/auth/server";
import { calculateSessionPricing } from "@/lib/billing/pricing-engine";
import {
  type BillingSegment,
  type CreditBucket,
  type Customer,
  type Device,
  type EmergencyAuditEntry,
  type Rig,
  type SessionRating,
  type SessionRecord,
  type UsageInterval,
  DEVICE_PLAN_CATALOG,
} from "@/lib/domain/contracts";
import { assertSessionTransition } from "@/lib/domain/state-machine";
import {
  devAcceptSession,
  devCancelOrRejectSession,
  devConfirmParticipantConnected,
  devCreateSessionRequest,
  devEndAndFinalizeSession,
  devFlagSessionEmergency,
  devGetSessionById,
  devGetSessionCostEstimate,
  devListSessionsForActor,
  devMarkSessionConnecting,
  devPauseActiveSession,
  devRateSession,
  devRecordSessionHeartbeat,
  devResumePausedSession,
  isLocalDevAdapterActive,
  withDevRead,
  withDevWrite,
} from "@/lib/dev/local-store";
import { getServerEnv } from "@/lib/env";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getDeviceHoursSummary } from "@/lib/repositories/billing-ledger";

const SESSIONS_COL = "sessions";
const RIGS_COL = "rigs";
const DEVICES_COL = "devices";
const CUSTOMERS_COL = "customers";
const INTERVALS_COL = "usageIntervals";
const SEGMENTS_COL = "billingSegments";
const BUCKETS_COL = "creditBuckets";
const LEDGER_COL = "creditLedger";
const AUDIT_COL = "emergencyAuditLogs";

const OPEN_STATUSES = new Set([
  "Requested",
  "Accepted",
  "Connecting",
  "Active",
  "Paused",
  "Reconnecting",
]);

export class SessionWorkflowError extends Error {
  constructor(
    public readonly code:
      | "SESSION_NOT_FOUND"
      | "SESSION_ALREADY_CLAIMED"
      | "RIG_NOT_FOUND"
      | "DEVICE_NOT_FOUND"
      | "DEVICE_NOT_PAIRED"
      | "INVALID_TRANSITION"
      | "NO_EXPERT_ASSIGNED"
      | "SESSION_NOT_ENDED"
      | "EMERGENCY_UNAUTHORIZED"
      | "FORBIDDEN",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "SessionWorkflowError";
  }
}

function mapSessionError(err: unknown): never {
  if (err instanceof SessionWorkflowError) throw err;
  const msg = err instanceof Error ? err.message : "";
  switch (msg) {
    case "SESSION_NOT_FOUND":
      throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
    case "SESSION_ALREADY_CLAIMED":
      throw new SessionWorkflowError(
        "SESSION_ALREADY_CLAIMED",
        "This assistance request was already claimed or closed.",
        409
      );
    case "RIG_NOT_FOUND":
      throw new SessionWorkflowError("RIG_NOT_FOUND", "Rig not found for tenant.", 404);
    case "DEVICE_NOT_FOUND":
      throw new SessionWorkflowError("DEVICE_NOT_FOUND", "Device not found for rig.", 404);
    case "DEVICE_NOT_PAIRED":
      throw new SessionWorkflowError(
        "DEVICE_NOT_PAIRED",
        "Device is revoked or rig is no longer paired.",
        409
      );
    case "NO_EXPERT_ASSIGNED":
      throw new SessionWorkflowError(
        "NO_EXPERT_ASSIGNED",
        "Cannot rate a session before a remote expert joined.",
        409
      );
    case "SESSION_NOT_ENDED":
      throw new SessionWorkflowError(
        "SESSION_NOT_ENDED",
        "Expert rating can be submitted after the video call ends.",
        409
      );
    case "EMERGENCY_UNAUTHORIZED":
      throw new SessionWorkflowError(
        "EMERGENCY_UNAUTHORIZED",
        "Your role is not authorized by customer policy to flag emergency rate. Attempt logged.",
        403
      );
    case "FORBIDDEN":
      throw new SessionWorkflowError("FORBIDDEN", "Access denied for this session.", 403);
    default:
      if (msg.startsWith("Invalid session state transition")) {
        throw new SessionWorkflowError("INVALID_TRANSITION", msg, 409);
      }
      throw err;
  }
}

export function canActorAccessSession(
  ctx: AuthContext,
  session: SessionRecord
): boolean {
  if (ctx.role === "platform_admin" || ctx.role === "remote_expert") {
    return true;
  }
  if (session.customerId !== ctx.customerId) {
    return false;
  }
  if (ctx.role === "rig_supervisor") {
    return canActorAccessRig(ctx, session.rigId);
  }
  return true;
}

export async function createSessionRequest(
  ctx: AuthContext,
  input: { rigId: string; deviceId: string; issueSummary: string }
): Promise<SessionRecord> {
  try {
    if (!canActorAccessRig(ctx, input.rigId)) {
      throw new SessionWorkflowError(
        "FORBIDDEN",
        "Supervisors can only start sessions for their assigned rig.",
        403
      );
    }
    const currency = getServerEnv().BILLING_CURRENCY;
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devCreateSessionRequest({
          customerId: ctx.customerId,
          rigId: input.rigId,
          deviceId: input.deviceId,
          technicianId: ctx.uid,
          technicianName: ctx.user.name,
          requirePairedByUser: ctx.role === "technician",
          issueSummary: input.issueSummary,
          currency,
        })
      );
    }

    const db = getAdminFirestore();
    const [custSnap, rigSnap, devSnap, existingSnap] = await Promise.all([
      db.collection(CUSTOMERS_COL).doc(ctx.customerId).get(),
      db.collection(RIGS_COL).doc(input.rigId).get(),
      db.collection(DEVICES_COL).doc(input.deviceId).get(),
      db
        .collection(SESSIONS_COL)
        .where("customerId", "==", ctx.customerId)
        .where("deviceId", "==", input.deviceId)
        .get(),
    ]);

    const customer = custSnap.data() as Customer | undefined;
    const rig = rigSnap.data() as Rig | undefined;
    const device = devSnap.data() as Device | undefined;

    if (!customer || !rig || rig.customerId !== ctx.customerId) {
      throw new Error("RIG_NOT_FOUND");
    }
    if (!device || device.customerId !== ctx.customerId || device.rigId !== rig.rigId) {
      throw new Error("DEVICE_NOT_FOUND");
    }
    if (device.pairingStatus !== "paired" || rig.status !== "paired") {
      throw new Error("DEVICE_NOT_PAIRED");
    }
    if (ctx.role === "technician" && device.pairedByUserId !== ctx.uid) {
      throw new Error("DEVICE_NOT_PAIRED");
    }

    const existing = existingSnap.docs
      .map((d) => d.data() as SessionRecord)
      .find((s) => OPEN_STATUSES.has(s.status));
    if (existing) return existing;

    const now = new Date().toISOString();
    const sessionId = `sess_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const session: SessionRecord = {
      sessionId,
      customerId: ctx.customerId,
      companyName: customer.companyName,
      rigId: rig.rigId,
      rigName: rig.rigName,
      location: rig.location,
      deviceId: device.deviceId,
      deviceLabel: device.deviceLabel,
      cameraAngle: device.cameraAngle,
      technicianId: ctx.uid,
      technicianName: ctx.user.name,
      expertId: null,
      expertName: null,
      issueSummary: input.issueSummary,
      livekitRoomName: null,
      status: "Requested",
      requestedAt: now,
      acceptedAt: null,
      technicianJoinedAt: null,
      expertJoinedAt: null,
      lastTechnicianHeartbeatAt: null,
      lastExpertHeartbeatAt: null,
      reconnectingSince: null,
      emergencyActivatedAt: null,
      emergencyReason: null,
      emergencyAuthorizedBy: null,
      endedAt: null,
      finalizedAt: null,
      cancelledAt: null,
      failureReason: null,
      rating: null,
      totalBillableSeconds: 0,
      billableMinutes: 0,
      planMinutesUsed: 0,
      extraCreditMinutesUsed: 0,
      overageMinutes: 0,
      overageCostCents: 0,
      totalCostCents: 0,
      currency,
    };

    await db.collection(SESSIONS_COL).doc(sessionId).set(session);
    return session;
  } catch (err) {
    mapSessionError(err);
  }
}

export async function listSessionsForActor(
  ctx: AuthContext
): Promise<SessionRecord[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() =>
      devListSessionsForActor({
        customerId: ctx.customerId,
        role: ctx.role,
        assignedRigId: ctx.user.assignedRigId ?? null,
      })
    );
  }

  const db = getAdminFirestore();
  const snap =
    ctx.role === "remote_expert" || ctx.role === "platform_admin"
      ? await db.collection(SESSIONS_COL).get()
      : await db
          .collection(SESSIONS_COL)
          .where("customerId", "==", ctx.customerId)
          .get();

  return snap.docs
    .map((d) => d.data() as SessionRecord)
    .filter((s) => canActorAccessRig(ctx, s.rigId))
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

export async function getSessionForActor(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord | null> {
  const session = isLocalDevAdapterActive()
    ? await withDevRead(() => devGetSessionById(sessionId))
    : ((await getAdminFirestore().collection(SESSIONS_COL).doc(sessionId).get()).data() as
        | SessionRecord
        | undefined) ?? null;

  if (!session) return null;
  if (!canActorAccessSession(ctx, session)) {
    throw new SessionWorkflowError(
      "FORBIDDEN",
      "Cross-tenant session access denied.",
      403
    );
  }
  return session;
}

export async function acceptSessionAtomically(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devAcceptSession({
          sessionId,
          expertId: ctx.uid,
          expertName: ctx.user.name,
        })
      );
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);

    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Accepted" && session.expertId === ctx.uid) {
        return session;
      }
      if (session.status !== "Requested") {
        throw new Error("SESSION_ALREADY_CLAIMED");
      }

      assertSessionTransition(session.status, "Accepted");
      const now = new Date().toISOString();
      const updated: SessionRecord = {
        ...session,
        status: "Accepted",
        expertId: ctx.uid,
        expertName: ctx.user.name,
        acceptedAt: now,
        livekitRoomName: `rr-session-${session.sessionId}`,
      };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function markSessionConnecting(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devMarkSessionConnecting(sessionId));
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Connecting" || session.status === "Active") {
        return session;
      }
      assertSessionTransition(session.status, "Connecting");
      const updated: SessionRecord = { ...session, status: "Connecting" };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function confirmParticipantConnected(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }
  const party: "technician" | "expert" =
    ctx.role === "remote_expert" ? "expert" : "technician";

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devConfirmParticipantConnected({ sessionId, party })
      );
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (
        session.status === "Ended" ||
        session.status === "Finalized" ||
        session.status === "Invoiced" ||
        session.status === "Cancelled" ||
        session.status === "Failed"
      ) {
        return session;
      }

      const now = new Date().toISOString();
      let updated: SessionRecord = {
        ...session,
        ...(party === "technician"
          ? {
              technicianJoinedAt: session.technicianJoinedAt ?? now,
              lastTechnicianHeartbeatAt: now,
            }
          : {
              expertJoinedAt: session.expertJoinedAt ?? now,
              lastExpertHeartbeatAt: now,
            }),
      };

      if (updated.status === "Accepted") {
        assertSessionTransition("Accepted", "Connecting");
        updated = { ...updated, status: "Connecting" };
      }

      if (
        updated.technicianJoinedAt &&
        updated.expertJoinedAt &&
        (updated.status === "Connecting" || updated.status === "Reconnecting")
      ) {
        assertSessionTransition(updated.status, "Active");
        updated = { ...updated, status: "Active", reconnectingSince: null };

        const openSnap = await tx.get(
          db
            .collection(INTERVALS_COL)
            .where("sessionId", "==", sessionId)
            .where("endTime", "==", null)
        );
        if (openSnap.empty) {
          const intervalId = `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
          const interval: UsageInterval = {
            intervalId,
            sessionId,
            customerId: session.customerId,
            deviceId: session.deviceId,
            startTime: now,
            endTime: null,
            closedReason: null,
          };
          tx.set(db.collection(INTERVALS_COL).doc(intervalId), interval);
        }
      }

      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function pauseActiveSession(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }
  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devPauseActiveSession(sessionId));
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Paused") return session;
      assertSessionTransition(session.status, "Paused");

      const now = new Date().toISOString();
      const openSnap = await tx.get(
        db
          .collection(INTERVALS_COL)
          .where("sessionId", "==", sessionId)
          .where("endTime", "==", null)
      );
      for (const doc of openSnap.docs) {
        tx.update(doc.ref, { endTime: now, closedReason: "pause" });
      }
      const updated: SessionRecord = { ...session, status: "Paused" };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function resumePausedSession(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }
  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devResumePausedSession(sessionId));
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Active") return session;
      assertSessionTransition(session.status, "Active");

      const now = new Date().toISOString();
      const openSnap = await tx.get(
        db
          .collection(INTERVALS_COL)
          .where("sessionId", "==", sessionId)
          .where("endTime", "==", null)
      );
      if (openSnap.empty) {
        const intervalId = `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
        const interval: UsageInterval = {
          intervalId,
          sessionId,
          customerId: session.customerId,
          deviceId: session.deviceId,
          startTime: now,
          endTime: null,
          closedReason: null,
        };
        tx.set(db.collection(INTERVALS_COL).doc(intervalId), interval);
      }
      const updated: SessionRecord = {
        ...session,
        status: "Active",
        reconnectingSince: null,
      };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function recordSessionHeartbeat(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }
  const party: "technician" | "expert" =
    ctx.role === "remote_expert" ? "expert" : "technician";

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devRecordSessionHeartbeat({ sessionId, party })
      );
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    const now = new Date().toISOString();
    await ref.update(
      party === "technician"
        ? { lastTechnicianHeartbeatAt: now }
        : { lastExpertHeartbeatAt: now }
    );
    const refreshed = await ref.get();
    return refreshed.data() as SessionRecord;
  } catch (err) {
    mapSessionError(err);
  }
}

export async function flagSessionEmergency(
  ctx: AuthContext,
  sessionId: string,
  reason: string
): Promise<{ session: SessionRecord; audit: EmergencyAuditEntry }> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devFlagSessionEmergency({
          sessionId,
          actorUserId: ctx.uid,
          actorRole: ctx.role,
          reason,
        })
      );
    }

    const db = getAdminFirestore();
    const sessRef = db.collection(SESSIONS_COL).doc(sessionId);
    const custSnap = await db
      .collection(CUSTOMERS_COL)
      .doc(existing.customerId)
      .get();
    const customer = custSnap.data() as Customer;
    const now = new Date().toISOString();
    const allowed =
      ctx.role === "platform_admin" ||
      customer.emergencyPolicy.allowedRoles.includes(ctx.role);

    const audit: EmergencyAuditEntry = {
      auditId: `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      customerId: existing.customerId,
      sessionId,
      actorUserId: ctx.uid,
      actorRole: ctx.role,
      authorized: allowed,
      reason,
      previousRateType: existing.emergencyActivatedAt ? "emergency" : "standard",
      newRateType: allowed ? "emergency" : "standard",
      policyVersion: customer.emergencyPolicy.policyVersion,
      timestamp: now,
    };
    await db.collection(AUDIT_COL).doc(audit.auditId).set(audit);

    if (!allowed) {
      throw new Error("EMERGENCY_UNAUTHORIZED");
    }

    if (existing.emergencyActivatedAt) {
      return { session: existing, audit };
    }

    const updated: SessionRecord = {
      ...existing,
      emergencyActivatedAt: now,
      emergencyReason: reason,
      emergencyAuthorizedBy: ctx.user.name,
    };
    await sessRef.set(updated);
    return { session: updated, audit };
  } catch (err) {
    mapSessionError(err);
  }
}

export async function cancelOrRejectSession(
  ctx: AuthContext,
  sessionId: string,
  reason?: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devCancelOrRejectSession({ sessionId, reason })
      );
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Cancelled") return session;
      assertSessionTransition(session.status, "Cancelled");
      const updated: SessionRecord = {
        ...session,
        status: "Cancelled",
        cancelledAt: new Date().toISOString(),
        failureReason: reason ?? null,
      };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function endSessionPreBilling(
  ctx: AuthContext,
  sessionId: string
): Promise<SessionRecord> {
  const existing = await getSessionForActor(ctx, sessionId);
  if (!existing) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }

  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devEndAndFinalizeSession(sessionId));
    }

    const db = getAdminFirestore();
    const sessRef = db.collection(SESSIONS_COL).doc(sessionId);
    const now = new Date().toISOString();
    const env = getServerEnv();

    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(sessRef);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.status === "Finalized" || session.status === "Invoiced") {
        return session;
      }
      if (session.status === "Requested" || session.status === "Accepted") {
        assertSessionTransition(session.status, "Cancelled");
        const cancelled: SessionRecord = {
          ...session,
          status: "Cancelled",
          cancelledAt: now,
        };
        tx.set(sessRef, cancelled);
        return cancelled;
      }

      const [intSnap, devSnap, bucketsSnap, consumedSnap] = await Promise.all([
        tx.get(db.collection(INTERVALS_COL).where("sessionId", "==", sessionId)),
        tx.get(db.collection(DEVICES_COL).doc(session.deviceId)),
        tx.get(
          db
            .collection(BUCKETS_COL)
            .where("customerId", "==", session.customerId)
            .where("deviceId", "==", session.deviceId)
        ),
        tx.get(
          db
            .collection(LEDGER_COL)
            .where("sessionId", "==", sessionId)
            .where("customerId", "==", session.customerId)
        ),
      ]);

      const intervals: UsageInterval[] = [];
      for (const doc of intSnap.docs) {
        const iv = doc.data() as UsageInterval;
        if (iv.endTime === null) {
          tx.update(doc.ref, { endTime: now, closedReason: "end" });
          intervals.push({ ...iv, endTime: now, closedReason: "end" });
        } else {
          intervals.push(iv);
        }
      }

      const device = devSnap.exists ? (devSnap.data() as Device) : undefined;
      const plan =
        DEVICE_PLAN_CATALOG[device?.planTier ?? "pack_10h"] ??
        DEVICE_PLAN_CATALOG.pack_10h;

      const pricing = calculateSessionPricing({
        intervals: intervals.map((i) => ({
          startTimeIso: i.startTime,
          endTimeIso: i.endTime ?? now,
        })),
        config: {
          afterHoursUtcStart: env.AFTER_HOURS_UTC_START,
          afterHoursUtcEnd: env.AFTER_HOURS_UTC_END,
          standardRatePerMinuteCents: plan.standardRatePerMinuteCents,
          emergencyRatePerMinuteCents: plan.emergencyRatePerMinuteCents,
          currency: session.currency,
        },
        manualEmergencyActivatedAtIso: session.emergencyActivatedAt,
        referenceNowIso: now,
        isFinalized: true,
      });

      for (const seg of pricing.segments) {
        const segId = `seg_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
        const segRec: BillingSegment = {
          segmentId: segId,
          sessionId,
          customerId: session.customerId,
          startTime: seg.startTime,
          endTime: seg.endTime,
          rateType: seg.rateType,
          ratePerMinuteCents: seg.ratePerMinuteCents,
          durationSeconds: seg.durationSeconds,
          billableMinutes: seg.billableMinutes,
          amountCents: seg.amountCents,
          currency: session.currency,
        };
        tx.set(db.collection(SEGMENTS_COL).doc(segId), segRec);
      }

      let planMinutesUsed = 0;
      let extraCreditMinutesUsed = 0;
      let overageMinutes = 0;
      let overageCostCents = 0;

      if (consumedSnap.empty && pricing.totalCreditMinutesRequired > 0) {
        let remainingToDeduct = pricing.totalCreditMinutesRequired;
        const nowMs = Date.now();
        const buckets = bucketsSnap.docs
          .map((d) => ({ ref: d.ref, data: d.data() as CreditBucket }))
          .filter(
            (b) =>
              b.data.remainingMinutes > 0 &&
              (!b.data.expiresAt || Date.parse(b.data.expiresAt) > nowMs)
          );

        const order = (s: CreditBucket["source"]) =>
          s === "plan_rollover" ? 0 : s === "plan_monthly" ? 1 : 2;
        buckets.sort((a, b) => order(a.data.source) - order(b.data.source));

        for (const b of buckets) {
          if (remainingToDeduct <= 0) break;
          const take = Math.min(b.data.remainingMinutes, remainingToDeduct);
          tx.update(b.ref, { remainingMinutes: b.data.remainingMinutes - take });
          remainingToDeduct -= take;

          if (b.data.source === "extra_credit") extraCreditMinutesUsed += take;
          else planMinutesUsed += take;

          const entryId = `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
          tx.set(db.collection(LEDGER_COL).doc(entryId), {
            entryId,
            customerId: session.customerId,
            deviceId: session.deviceId,
            sessionId,
            transactionType: "consume",
            bucketSource: b.data.source,
            minutes: -take,
            amountCents: 0,
            currency: session.currency,
            timestamp: now,
            referenceId: sessionId,
            note: `Session ${session.rigName} (${pricing.standardBillableMinutes}m std + ${pricing.emergencyBillableMinutes}m emg@2x)`,
          });
        }

        if (remainingToDeduct > 0) {
          overageMinutes = remainingToDeduct;
          overageCostCents = overageMinutes * plan.standardRatePerMinuteCents;
          const entryId = `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
          tx.set(db.collection(LEDGER_COL).doc(entryId), {
            entryId,
            customerId: session.customerId,
            deviceId: session.deviceId,
            sessionId,
            transactionType: "overage",
            bucketSource: "overage",
            minutes: overageMinutes,
            amountCents: overageCostCents,
            currency: session.currency,
            timestamp: now,
            referenceId: sessionId,
            note: "Metered overage accrued after device hours reached zero",
          });
        }
      }

      if (session.status !== "Ended") {
        assertSessionTransition(session.status, "Ended");
      }
      assertSessionTransition("Ended", "Finalized");

      const finalized: SessionRecord = {
        ...session,
        status: "Finalized",
        endedAt: session.endedAt ?? now,
        finalizedAt: now,
        totalBillableSeconds: pricing.totalRawSeconds,
        billableMinutes: pricing.totalBillableMinutes,
        planMinutesUsed,
        extraCreditMinutesUsed,
        overageMinutes,
        overageCostCents,
        totalCostCents: pricing.totalAmountCents,
      };
      tx.set(sessRef, finalized);
      return finalized;
    });
  } catch (err) {
    mapSessionError(err);
  }
}

export async function getSessionCostEstimate(
  ctx: AuthContext,
  sessionId: string
) {
  const session = await getSessionForActor(ctx, sessionId);
  if (!session) {
    throw new SessionWorkflowError("SESSION_NOT_FOUND", "Session not found.", 404);
  }

  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetSessionCostEstimate(sessionId));
  }

  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const env = getServerEnv();
  const [intSnap, devSnap, deviceWallet] = await Promise.all([
    db.collection(INTERVALS_COL).where("sessionId", "==", sessionId).get(),
    db.collection(DEVICES_COL).doc(session.deviceId).get(),
    getDeviceHoursSummary(session.customerId, session.deviceId),
  ]);

  const intervals = intSnap.docs
    .map((d) => d.data() as UsageInterval)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const device = devSnap.exists ? (devSnap.data() as Device) : undefined;
  const plan =
    DEVICE_PLAN_CATALOG[device?.planTier ?? "pack_10h"] ??
    DEVICE_PLAN_CATALOG.pack_10h;
  const isFinalized =
    session.status === "Finalized" || session.status === "Invoiced";

  const pricing = calculateSessionPricing({
    intervals: intervals.map((i) => ({
      startTimeIso: i.startTime,
      endTimeIso: i.endTime ?? now,
    })),
    config: {
      afterHoursUtcStart: env.AFTER_HOURS_UTC_START,
      afterHoursUtcEnd: env.AFTER_HOURS_UTC_END,
      standardRatePerMinuteCents: plan.standardRatePerMinuteCents,
      emergencyRatePerMinuteCents: plan.emergencyRatePerMinuteCents,
      currency: session.currency,
    },
    manualEmergencyActivatedAtIso: session.emergencyActivatedAt,
    referenceNowIso: now,
    isFinalized,
  });

  const projectedOverageMinutes = isFinalized
    ? session.overageMinutes
    : Math.max(
        0,
        pricing.totalCreditMinutesRequired - deviceWallet.totalMinutesRemaining
      );

  return {
    session,
    pricing,
    deviceWallet,
    projectedOverageMinutes,
    isOveraging: projectedOverageMinutes > 0,
  };
}

export async function rateCompletedSession(
  ctx: AuthContext,
  sessionId: string,
  input: { stars: number; comment: string }
): Promise<SessionRecord> {
  try {
    const stars = Math.min(5, Math.max(1, Math.round(input.stars))) as
      | 1
      | 2
      | 3
      | 4
      | 5;

    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() =>
        devRateSession({
          sessionId,
          customerId: ctx.customerId,
          stars,
          comment: input.comment,
          ratedByUserId: ctx.uid,
          ratedByName: ctx.user.name,
        })
      );
    }

    const db = getAdminFirestore();
    const ref = db.collection(SESSIONS_COL).doc(sessionId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("SESSION_NOT_FOUND");
      const session = snap.data() as SessionRecord;
      if (session.customerId !== ctx.customerId) {
        throw new Error("FORBIDDEN");
      }
      if (!session.expertId) {
        throw new Error("NO_EXPERT_ASSIGNED");
      }
      if (
        session.status !== "Ended" &&
        session.status !== "Finalized" &&
        session.status !== "Invoiced"
      ) {
        throw new Error("SESSION_NOT_ENDED");
      }

      const rating: SessionRating = {
        stars,
        comment: input.comment,
        ratedByUserId: ctx.uid,
        ratedByName: ctx.user.name,
        ratedAt: new Date().toISOString(),
      };

      const updated: SessionRecord = {
        ...session,
        rating,
      };
      tx.set(ref, updated);
      return updated;
    });
  } catch (err) {
    mapSessionError(err);
  }
}
