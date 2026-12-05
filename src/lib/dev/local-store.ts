import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { get as blobGet, put as blobPut } from "@vercel/blob";
import {
  type BillingSegment,
  type CreditBucket,
  type CreditLedgerEntry,
  type Customer,
  type Device,
  type DeviceHoursSummary,
  type DevicePlanTier,
  type DeviceType,
  type EmergencyAuditEntry,
  type HourTopupRequest,
  type PairingTokenRecord,
  type Rig,
  type RigWithDevices,
  type Role,
  type SessionRating,
  type SessionRecord,
  type StripeWebhookEventRecord,
  type SyncedInvoiceRecord,
  type UsageInterval,
  type UserProfile,
  DEVICE_PLAN_CATALOG,
} from "@/lib/domain/contracts";
import { calculateSessionPricing } from "@/lib/billing/pricing-engine";
import { assertSessionTransition } from "@/lib/domain/state-machine";
import { getIntegrationReadiness, getServerEnv } from "@/lib/env";

interface LocalDevUserRecord extends UserProfile {
  passwordHash: string;
}

interface LocalDevStoreData {
  customers: Record<string, Customer>;
  users: Record<string, LocalDevUserRecord>;
  rigs: Record<string, Rig>;
  devices: Record<string, Device>;
  pairingTokens: Record<string, PairingTokenRecord>;
  sessions: Record<string, SessionRecord>;
  usageIntervals: Record<string, UsageInterval>;
  billingSegments: Record<string, BillingSegment>;
  creditBuckets: Record<string, CreditBucket>;
  creditLedger: CreditLedgerEntry[];
  topupRequests: Record<string, HourTopupRequest>;
  emergencyAuditLogs: EmergencyAuditEntry[];
  stripeEvents: Record<string, StripeWebhookEventRecord>;
  syncedInvoices: Record<string, SyncedInvoiceRecord>;
}

const DEV_DATA_DIR =
  process.env.VERCEL === "1"
    ? path.join(os.tmpdir(), "remoterig-dev-data")
    : path.join(process.cwd(), ".dev-data");
const DEV_STORE_PATH = path.join(DEV_DATA_DIR, "store.json");
const BLOB_STORE_PATH = "remoterig/demo-store-v1.json";
const DEV_TOKEN_SECRET = "remoterig-local-dev-adapter-secret-only";
export const DEV_SESSION_COOKIE_NAME = "__dev_session";

declare global {
  var __remoterigLocalDevStore: LocalDevStoreData | undefined;
  var __remoterigHydratePromise: Promise<void> | undefined;
  var __remoterigLastHydratedAt: number | undefined;
  var __remoterigWriteQueue: Promise<unknown> | undefined;
}

function isRemoteBlobStoreEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function isLocalDevAdapterActive(): boolean {
  if (typeof window !== "undefined") return false;
  const env = getServerEnv();
  if (env.ENABLE_LOCAL_DEV_ADAPTER !== "true") return false;
  if (env.NODE_ENV === "production") return true;
  const readiness = getIntegrationReadiness();
  return !readiness.firebaseAdmin.configured;
}

function hashDevPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

function verifyDevPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return crypto.timingSafeEqual(
    Buffer.from(hash, "hex"),
    Buffer.from(derived, "hex")
  );
}

function buildSeedRigsAndDevices(now: string): {
  rigs: Record<string, Rig>;
  devices: Record<string, Device>;
} {
  const shellId = "cust_shell_demo";
  const bpId = "cust_bp_demo";

  const rigs: Record<string, Rig> = {
    rig_shell_001: {
      rigId: "rig_shell_001",
      customerId: shellId,
      rigName: "BRENT ALPHA",
      location: "North Sea, UK",
      deviceIds: [],
      status: "unpaired",
      createdAt: now,
    },
    rig_bp_001: {
      rigId: "rig_bp_001",
      customerId: bpId,
      rigName: "THUNDER HORSE",
      location: "Gulf of Mexico, US",
      deviceIds: ["dev_bp_001", "dev_bp_002"],
      status: "paired",
      createdAt: now,
    },
  };

  const devices: Record<string, Device> = {
    dev_bp_001: {
      deviceId: "dev_bp_001",
      customerId: bpId,
      rigId: "rig_bp_001",
      deviceType: "smart_glasses",
      deviceLabel: "Vuzix M400 · Thunder Horse",
      cameraAngle: "Primary Helmet POV",
      pairingStatus: "paired",
      lastConnectedAt: now,
      createdAt: now,
    },
    dev_bp_002: {
      deviceId: "dev_bp_002",
      customerId: bpId,
      rigId: "rig_bp_001",
      deviceType: "smart_glasses",
      deviceLabel: "RealWear 520 · BOP Stack",
      cameraAngle: "BOP Stack Side Angle",
      pairingStatus: "paired",
      lastConnectedAt: now,
      createdAt: now,
    },
  };

  return { rigs, devices };
}

function buildSeedStore(): LocalDevStoreData {
  const now = new Date().toISOString();
  const providerId = "org_remoterig_hq";
  const shellId = "cust_shell_demo";
  const bpId = "cust_bp_demo";
  const demoPassHash = hashDevPassword("demo12345");

  const defaultPolicy = (actorId: string): Customer["emergencyPolicy"] => ({
    allowedRoles: ["rig_supervisor", "customer_billing_admin"],
    requireSupervisorApproval: false,
    policyVersion: 1,
    updatedAt: now,
    updatedByUserId: actorId,
  });

  const customers: Record<string, Customer> = {
    [providerId]: {
      customerId: providerId,
      companyName: "RemoteRig Expert HQ",
      country: "India",
      orgType: "service_provider",
      stripeCustomerId: null,
      subscriptionId: null,
      planTier: null,
      billingStatus: "active",
      emergencyPolicy: defaultPolicy("usr_remoterig_ops"),
      createdAt: now,
    },
    [shellId]: {
      customerId: shellId,
      companyName: "Shell",
      country: "United Kingdom",
      orgType: "customer",
      stripeCustomerId: null,
      subscriptionId: null,
      planTier: null,
      billingStatus: "unsubscribed",
      emergencyPolicy: defaultPolicy("usr_shell_admin"),
      createdAt: now,
    },
    [bpId]: {
      customerId: bpId,
      companyName: "BP",
      country: "United Kingdom",
      orgType: "customer",
      stripeCustomerId: null,
      subscriptionId: null,
      planTier: null,
      billingStatus: "unsubscribed",
      emergencyPolicy: defaultPolicy("usr_bp_admin"),
      createdAt: now,
    },
  };

  const users: Record<string, LocalDevUserRecord> = {
    usr_chennai_expert: {
      userId: "usr_chennai_expert",
      customerId: providerId,
      name: "Arjun Subramanian",
      email: "expert@remoterig.local",
      role: "remote_expert",
      permissions: ["sessions:accept", "sessions:manage"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_remoterig_ops: {
      userId: "usr_remoterig_ops",
      customerId: providerId,
      name: "Priya Nair",
      email: "ops@remoterig.local",
      role: "platform_admin",
      permissions: ["*"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_shell_admin: {
      userId: "usr_shell_admin",
      customerId: shellId,
      name: "Amina Hassan",
      email: "admin@shell-ops.local",
      role: "customer_billing_admin",
      permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_shell_supervisor: {
      userId: "usr_shell_supervisor",
      customerId: shellId,
      name: "David Ochieng",
      email: "supervisor@shell-ops.local",
      role: "rig_supervisor",
      assignedRigId: "rig_shell_001",
      permissions: ["rigs:read", "sessions:view", "billing:request_hours", "emergency:authorize"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_shell_tech: {
      userId: "usr_shell_tech",
      customerId: shellId,
      name: "Samuel Kamau",
      email: "tech@shell-ops.local",
      role: "technician",
      permissions: ["sessions:request", "rigs:pair"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_bp_admin: {
      userId: "usr_bp_admin",
      customerId: bpId,
      name: "Chinedu Okafor",
      email: "admin@bp-ops.local",
      role: "customer_billing_admin",
      permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
    usr_bp_tech: {
      userId: "usr_bp_tech",
      customerId: bpId,
      name: "Tariq Al-Mansoor",
      email: "tech@bp-ops.local",
      role: "technician",
      permissions: ["sessions:request", "rigs:pair"],
      active: true,
      createdAt: now,
      passwordHash: demoPassHash,
    },
  };

  const { rigs, devices } = buildSeedRigsAndDevices(now);

  return {
    customers,
    users,
    rigs,
    devices,
    pairingTokens: {},
    sessions: {},
    usageIntervals: {},
    billingSegments: {},
    creditBuckets: {},
    creditLedger: [],
    topupRequests: {},
    emergencyAuditLogs: [],
    stripeEvents: {},
    syncedInvoices: {},
  };
}

function normalizeStoreData(
  parsed: Partial<LocalDevStoreData>
): { data: LocalDevStoreData; mutated: boolean } {
  let mutated = false;

  // Upgrade legacy seeds or missing RemoteRig HQ provider org
  if (
    parsed.customers?.cust_nairobi_demo ||
    parsed.customers?.cust_lagos_demo ||
    !parsed.customers?.org_remoterig_hq ||
    (parsed.rigs?.rig_shell_001 &&
      !Array.isArray(parsed.rigs.rig_shell_001.deviceIds))
  ) {
    return { data: buildSeedStore(), mutated: true };
  }

  if (!parsed.rigs || Object.keys(parsed.rigs).length === 0) {
    const { rigs, devices } = buildSeedRigsAndDevices(new Date().toISOString());
    parsed.rigs = rigs;
    parsed.devices = devices;
    mutated = true;
  }
  if (!parsed.devices) {
    parsed.devices = {};
    mutated = true;
  }
  if (!parsed.pairingTokens) {
    parsed.pairingTokens = {};
    mutated = true;
  }
  if (!parsed.sessions) {
    parsed.sessions = {};
    mutated = true;
  }
  if (!parsed.usageIntervals) {
    parsed.usageIntervals = {};
    mutated = true;
  }
  if (!parsed.billingSegments) {
    parsed.billingSegments = {};
    mutated = true;
  }
  if (!parsed.creditBuckets) {
    parsed.creditBuckets = {};
    mutated = true;
  }
  if (!parsed.creditLedger) {
    parsed.creditLedger = [];
    mutated = true;
  }
  if (!parsed.topupRequests) {
    parsed.topupRequests = {};
    mutated = true;
  }
  if (!parsed.emergencyAuditLogs) {
    parsed.emergencyAuditLogs = [];
    mutated = true;
  }
  if (!parsed.stripeEvents) {
    parsed.stripeEvents = {};
    mutated = true;
  }
  if (!parsed.syncedInvoices) {
    parsed.syncedInvoices = {};
    mutated = true;
  }

  // Migrate generic RIG-SHELL-001 / RIG-BP-001 names to real offshore platform names in-place
  const rigRenames: Record<string, { rigName: string; location: string }> = {
    rig_shell_001: { rigName: "BRENT ALPHA", location: "North Sea, UK" },
    rig_shell_002: { rigName: "PERDIDO SPAR", location: "Gulf of Mexico, US" },
    rig_shell_003: { rigName: "BONGA FPSO", location: "Niger Delta, NG" },
    rig_bp_001: { rigName: "THUNDER HORSE", location: "Gulf of Mexico, US" },
    rig_bp_002: { rigName: "CLAIR RIDGE", location: "Shetland, UK" },
  };
  for (const [id, next] of Object.entries(rigRenames)) {
    const existingRig = parsed.rigs[id];
    if (existingRig && existingRig.rigName.startsWith("RIG-")) {
      parsed.rigs[id] = {
        ...existingRig,
        rigName: next.rigName,
        location: next.location,
      };
      mutated = true;
    }
  }
  for (const [sessId, sess] of Object.entries(parsed.sessions)) {
    const renamed = rigRenames[sess.rigId];
    if (renamed && sess.rigName.startsWith("RIG-")) {
      parsed.sessions[sessId] = {
        ...sess,
        rigName: renamed.rigName,
        location: renamed.location,
      };
      mutated = true;
    }
  }

  // Remove legacy extra rigs and pre-seeded BRENT ALPHA cameras so only newly paired cameras exist
  for (const deprecatedRigId of ["rig_shell_002", "rig_shell_003", "rig_bp_002"]) {
    if (parsed.rigs[deprecatedRigId]) {
      delete parsed.rigs[deprecatedRigId];
      mutated = true;
    }
  }
  const legacySeedDeviceIds = new Set([
    "dev_mobile_002",
    "dev_glasses_001",
    "dev_glasses_002",
    "dev_mobile_001",
  ]);
  for (const legacyDeviceId of legacySeedDeviceIds) {
    if (parsed.devices?.[legacyDeviceId]) {
      delete parsed.devices[legacyDeviceId];
      mutated = true;
    }
  }
  if (parsed.rigs.rig_shell_001) {
    const existingIds = Array.isArray(parsed.rigs.rig_shell_001.deviceIds)
      ? parsed.rigs.rig_shell_001.deviceIds
      : [];
    const filteredIds = existingIds.filter((id) => !legacySeedDeviceIds.has(id));
    if (filteredIds.length !== existingIds.length) {
      parsed.rigs.rig_shell_001 = {
        ...parsed.rigs.rig_shell_001,
        deviceIds: filteredIds,
        status: filteredIds.length > 0 ? "paired" : "unpaired",
      };
      mutated = true;
    }
  }

  // Ensure seeded rig supervisor is bound to a single rig and lacks device-mutation perms
  if (parsed.users?.usr_shell_supervisor) {
    const sup = parsed.users.usr_shell_supervisor;
    if (!sup.assignedRigId || sup.permissions.includes("rigs:manage")) {
      parsed.users.usr_shell_supervisor = {
        ...sup,
        assignedRigId: sup.assignedRigId ?? "rig_shell_001",
        permissions: [
          "rigs:read",
          "sessions:view",
          "billing:request_hours",
          "emergency:authorize",
        ],
      };
      mutated = true;
    }
  }

  const normalized = parsed as LocalDevStoreData;
  return { data: normalized, mutated };
}

function readStore(): LocalDevStoreData {
  if (isRemoteBlobStoreEnabled() && globalThis.__remoterigLocalDevStore) {
    return globalThis.__remoterigLocalDevStore;
  }
  if (!fs.existsSync(DEV_STORE_PATH)) {
    if (process.env.VERCEL === "1" && globalThis.__remoterigLocalDevStore) {
      return globalThis.__remoterigLocalDevStore;
    }
    const seed = buildSeedStore();
    writeStore(seed);
    return seed;
  }
  const raw = fs.readFileSync(DEV_STORE_PATH, "utf-8");
  const parsed = JSON.parse(raw) as Partial<LocalDevStoreData>;
  const { data: normalized, mutated } = normalizeStoreData(parsed);
  if (mutated) {
    writeStore(normalized);
  }
  return normalized;
}

function writeStore(data: LocalDevStoreData): void {
  if (process.env.VERCEL === "1" || isRemoteBlobStoreEnabled()) {
    globalThis.__remoterigLocalDevStore = data;
    globalThis.__remoterigLastHydratedAt = Date.now();
  }
  try {
    fs.mkdirSync(DEV_DATA_DIR, { recursive: true });
    fs.writeFileSync(DEV_STORE_PATH, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    if (process.env.VERCEL !== "1") {
      throw err;
    }
  }
}

async function flushStoreToBlob(data: LocalDevStoreData): Promise<void> {
  if (!isRemoteBlobStoreEnabled()) return;
  try {
    await blobPut(BLOB_STORE_PATH, JSON.stringify(data), {
      access: "private",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
    });
    globalThis.__remoterigLastHydratedAt = Date.now();
  } catch (err) {
    console.error("Failed to write demo store to Vercel Blob:", err);
  }
}

export async function ensureDevStoreHydrated(
  forceFresh = false
): Promise<void> {
  if (!isRemoteBlobStoreEnabled()) return;
  const lastAt = globalThis.__remoterigLastHydratedAt ?? 0;
  if (
    !forceFresh &&
    globalThis.__remoterigLocalDevStore &&
    Date.now() - lastAt < 250
  ) {
    return;
  }
  if (globalThis.__remoterigHydratePromise) {
    return globalThis.__remoterigHydratePromise;
  }

  const promise = (async () => {
    try {
      const res = await blobGet(BLOB_STORE_PATH, {
        access: "private",
        useCache: false,
      });
      if (!res || res.statusCode !== 200 || !res.stream) {
        const seed = buildSeedStore();
        writeStore(seed);
        await flushStoreToBlob(seed);
        return;
      }
      const text = await new Response(res.stream).text();
      const parsed = JSON.parse(text) as Partial<LocalDevStoreData>;
      const { data: normalized, mutated } = normalizeStoreData(parsed);
      writeStore(normalized);
      if (mutated) {
        await flushStoreToBlob(normalized);
      }
    } catch (err) {
      console.error("Failed to hydrate demo store from Vercel Blob:", err);
      if (!globalThis.__remoterigLocalDevStore) {
        writeStore(buildSeedStore());
      }
    } finally {
      globalThis.__remoterigHydratePromise = undefined;
    }
  })();

  globalThis.__remoterigHydratePromise = promise;
  return promise;
}

export async function withDevRead<T>(fn: () => T): Promise<T> {
  await ensureDevStoreHydrated(false);
  return fn();
}

export async function withDevWrite<T>(fn: () => T): Promise<T> {
  const prev = globalThis.__remoterigWriteQueue ?? Promise.resolve();
  const next = prev.then(async () => {
    await ensureDevStoreHydrated(true);
    const result = fn();
    if (isRemoteBlobStoreEnabled() && globalThis.__remoterigLocalDevStore) {
      await flushStoreToBlob(globalThis.__remoterigLocalDevStore);
    }
    return result;
  });
  globalThis.__remoterigWriteQueue = next.catch(() => undefined);
  return next;
}

function stripPassword(record: LocalDevUserRecord): UserProfile {
  const { passwordHash: _ignored, ...profile } = record;
  void _ignored;
  return profile;
}

export function createDevSessionToken(userId: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 5;
  const payload = `${userId}.${exp}`;
  const sig = crypto
    .createHmac("sha256", DEV_TOKEN_SECRET)
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyDevSessionToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  if (!userId || !expStr || !sig) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;

  const expected = crypto
    .createHmac("sha256", DEV_TOKEN_SECRET)
    .update(`${userId}.${expStr}`)
    .digest("hex");

  if (expected.length !== sig.length) return null;
  const match = crypto.timingSafeEqual(
    Buffer.from(expected, "hex"),
    Buffer.from(sig, "hex")
  );
  return match ? userId : null;
}

export function listDevQuickAccounts(): Array<{
  userId: string;
  name: string;
  email: string;
  role: Role;
  companyName: string;
}> {
  const store = readStore();
  return Object.values(store.users).map((u) => ({
    userId: u.userId,
    name: u.name,
    email: u.email,
    role: u.role,
    companyName: store.customers[u.customerId]?.companyName ?? u.customerId,
  }));
}

export function devGetCustomerById(customerId: string): Customer | null {
  const store = readStore();
  return store.customers[customerId] ?? null;
}

export function devUpdateCustomerStripeState(
  customerId: string,
  patch: {
    stripeCustomerId?: string | null;
    stripeTestClockId?: string | null;
    testClockFrozenTime?: number | null;
    taxIdValue?: string | null;
    taxIdType?: string | null;
    billingStatus?: Customer["billingStatus"];
    billingAddress?: Customer["billingAddress"];
    country?: string;
  }
): Customer | null {
  const store = readStore();
  const existing = store.customers[customerId];
  if (!existing) return null;
  const updated: Customer = {
    ...existing,
    ...(patch.stripeCustomerId !== undefined
      ? { stripeCustomerId: patch.stripeCustomerId }
      : {}),
    ...(patch.stripeTestClockId !== undefined
      ? { stripeTestClockId: patch.stripeTestClockId }
      : {}),
    ...(patch.testClockFrozenTime !== undefined
      ? { testClockFrozenTime: patch.testClockFrozenTime }
      : {}),
    ...(patch.taxIdValue !== undefined
      ? { taxIdValue: patch.taxIdValue }
      : {}),
    ...(patch.taxIdType !== undefined
      ? { taxIdType: patch.taxIdType }
      : {}),
    ...(patch.billingStatus ? { billingStatus: patch.billingStatus } : {}),
    ...(patch.billingAddress !== undefined
      ? { billingAddress: patch.billingAddress }
      : {}),
    ...(patch.country ? { country: patch.country } : {}),
  };
  store.customers[customerId] = updated;
  writeStore(store);
  return updated;
}

export function devHasProcessedStripeEvent(eventId: string): boolean {
  const store = readStore();
  return Boolean(store.stripeEvents[eventId]);
}

export function devMarkStripeEventProcessed(params: {
  eventId: string;
  type: string;
  customerId?: string | null;
}): void {
  const store = readStore();
  store.stripeEvents[params.eventId] = {
    eventId: params.eventId,
    type: params.type,
    customerId: params.customerId ?? null,
    processedAt: new Date().toISOString(),
  };
  writeStore(store);
}

export function devUpsertSyncedInvoice(record: SyncedInvoiceRecord): void {
  const store = readStore();
  store.syncedInvoices[record.invoiceId] = record;
  writeStore(store);
}

export function devListSyncedInvoices(customerId: string): SyncedInvoiceRecord[] {
  const store = readStore();
  return Object.values(store.syncedInvoices)
    .filter((i) => i.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function devGetSyncedInvoiceById(
  customerId: string,
  invoiceId: string
): SyncedInvoiceRecord | null {
  const store = readStore();
  const rec = store.syncedInvoices[invoiceId];
  if (!rec || rec.customerId !== customerId) return null;
  return rec;
}

export function devListSessionsAndSegmentsForCustomer(customerId: string): {
  sessions: SessionRecord[];
  segments: BillingSegment[];
} {
  const store = readStore();
  const sessions = Object.values(store.sessions)
    .filter((s) => s.customerId === customerId)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const segments = Object.values(store.billingSegments).filter(
    (s) => s.customerId === customerId
  );
  return { sessions, segments };
}

export function devUpdateDeviceSubscriptionState(
  customerId: string,
  deviceId: string,
  patch: {
    stripeSubscriptionId?: string | null;
    planTier?: DevicePlanTier | null;
    subscriptionStatus?: Device["subscriptionStatus"];
  }
): Device | null {
  const store = readStore();
  const device = store.devices[deviceId];
  if (!device || device.customerId !== customerId) return null;
  const updated: Device = {
    ...device,
    ...(patch.stripeSubscriptionId !== undefined
      ? { stripeSubscriptionId: patch.stripeSubscriptionId }
      : {}),
    ...(patch.planTier !== undefined ? { planTier: patch.planTier } : {}),
    ...(patch.subscriptionStatus !== undefined
      ? { subscriptionStatus: patch.subscriptionStatus }
      : {}),
  };
  store.devices[deviceId] = updated;
  writeStore(store);
  return updated;
}

export function devGetUserById(userId: string): UserProfile | null {
  const store = readStore();
  const rec = store.users[userId];
  return rec ? stripPassword(rec) : null;
}

export function devAuthenticateEmailPassword(
  email: string,
  password: string
): UserProfile | null {
  const store = readStore();
  const found = Object.values(store.users).find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!found) return null;
  if (!verifyDevPassword(password, found.passwordHash)) return null;
  return stripPassword(found);
}

export function devListUsersForCustomer(customerId: string): UserProfile[] {
  const store = readStore();
  return Object.values(store.users)
    .filter((u) => u.customerId === customerId)
    .map(stripPassword)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function devRegisterCustomerAndAdmin(params: {
  email: string;
  password: string;
  name: string;
  companyName: string;
  country: string;
}): { customer: Customer; user: UserProfile } {
  const store = readStore();
  const exists = Object.values(store.users).some(
    (u) => u.email.toLowerCase() === params.email.trim().toLowerCase()
  );
  if (exists) {
    throw new Error("EMAIL_EXISTS");
  }

  const now = new Date().toISOString();
  const customerId = `cust_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const userId = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  const customer: Customer = {
    customerId,
    companyName: params.companyName,
    country: params.country,
    stripeCustomerId: null,
    subscriptionId: null,
    planTier: null,
    billingStatus: "unsubscribed",
    emergencyPolicy: {
      allowedRoles: ["rig_supervisor", "customer_billing_admin"],
      requireSupervisorApproval: false,
      policyVersion: 1,
      updatedAt: now,
      updatedByUserId: userId,
    },
    createdAt: now,
  };

  const userRecord: LocalDevUserRecord = {
    userId,
    customerId,
    name: params.name,
    email: params.email.trim(),
    role: "customer_billing_admin",
    permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
    active: true,
    createdAt: now,
    passwordHash: hashDevPassword(params.password),
  };

  store.customers[customerId] = customer;
  store.users[userId] = userRecord;
  writeStore(store);

  return { customer, user: stripPassword(userRecord) };
}

export function devCreateTenantUser(params: {
  customerId: string;
  name: string;
  email: string;
  password: string;
  role: Role;
  assignedRigId?: string | null;
}): UserProfile {
  const store = readStore();
  const exists = Object.values(store.users).some(
    (u) => u.email.toLowerCase() === params.email.trim().toLowerCase()
  );
  if (exists) {
    throw new Error("EMAIL_EXISTS");
  }

  let resolvedRigId: string | null | undefined = undefined;
  if (params.role === "rig_supervisor") {
    if (!params.assignedRigId) {
      throw new Error("SUPERVISOR_RIG_REQUIRED");
    }
    const rig = store.rigs[params.assignedRigId];
    if (!rig || rig.customerId !== params.customerId) {
      throw new Error("RIG_NOT_FOUND");
    }
    resolvedRigId = rig.rigId;
  }

  const now = new Date().toISOString();
  const userId = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  const permissionsByRole: Record<Role, string[]> = {
    technician: ["sessions:request", "rigs:pair"],
    remote_expert: ["sessions:accept", "sessions:manage"],
    rig_supervisor: ["rigs:read", "sessions:view", "billing:request_hours", "emergency:authorize"],
    customer_billing_admin: [
      "billing:manage",
      "rigs:manage",
      "users:manage",
      "emergency:authorize",
    ],
    platform_admin: ["*"],
  };

  const userRecord: LocalDevUserRecord = {
    userId,
    customerId: params.customerId,
    name: params.name,
    email: params.email.trim(),
    role: params.role,
    ...(resolvedRigId ? { assignedRigId: resolvedRigId } : {}),
    permissions: permissionsByRole[params.role],
    active: true,
    createdAt: now,
    passwordHash: hashDevPassword(params.password),
  };

  store.users[userId] = userRecord;
  writeStore(store);
  return stripPassword(userRecord);
}

export function devAssignSupervisorRig(params: {
  customerId: string;
  userId: string;
  assignedRigId: string;
}): UserProfile {
  const store = readStore();
  const user = store.users[params.userId];
  if (!user || user.customerId !== params.customerId) {
    throw new Error("USER_NOT_FOUND");
  }
  const rig = store.rigs[params.assignedRigId];
  if (!rig || rig.customerId !== params.customerId) {
    throw new Error("RIG_NOT_FOUND");
  }
  const updated: LocalDevUserRecord = {
    ...user,
    assignedRigId: rig.rigId,
  };
  store.users[params.userId] = updated;
  writeStore(store);
  return stripPassword(updated);
}


function hashPairingToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function findActiveTokenExpiryForRig(
  store: LocalDevStoreData,
  customerId: string,
  rigId: string
): string | null {
  const nowMs = Date.now();
  const active = Object.values(store.pairingTokens)
    .filter(
      (t) =>
        t.customerId === customerId &&
        t.rigId === rigId &&
        t.usedAt === null &&
        Date.parse(t.expiresAt) > nowMs
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return active ? active.expiresAt : null;
}

function getActiveDevicesForRig(
  store: LocalDevStoreData,
  customerId: string,
  rig: Rig
): Device[] {
  const ids = Array.isArray(rig.deviceIds) ? rig.deviceIds : [];
  return ids
    .map((id) => store.devices[id])
    .filter((d): d is Device => d !== undefined)
    .filter(
      (d) => d.customerId === customerId && d.pairingStatus === "paired"
    );
}

export function devListRigsForCustomer(customerId: string): RigWithDevices[] {
  const store = readStore();
  return Object.values(store.rigs)
    .filter((r) => r.customerId === customerId)
    .sort((a, b) => a.rigName.localeCompare(b.rigName))
    .map((rig) => ({
      rig,
      devices: getActiveDevicesForRig(store, customerId, rig),
      activePairingExpiresAt: findActiveTokenExpiryForRig(
        store,
        customerId,
        rig.rigId
      ),
    }));
}

export function devGetRigDetailForCustomer(
  customerId: string,
  rigId: string
): RigWithDevices | null {
  const store = readStore();
  const rig = store.rigs[rigId];
  if (!rig || rig.customerId !== customerId) return null;
  return {
    rig,
    devices: getActiveDevicesForRig(store, customerId, rig),
    activePairingExpiresAt: findActiveTokenExpiryForRig(
      store,
      customerId,
      rig.rigId
    ),
  };
}

export function devCreateRig(params: {
  customerId: string;
  rigName: string;
  location: string;
}): Rig {
  const store = readStore();
  const rigId = `rig_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const rig: Rig = {
    rigId,
    customerId: params.customerId,
    rigName: params.rigName,
    location: params.location,
    deviceIds: [],
    status: "unpaired",
    createdAt: new Date().toISOString(),
  };
  store.rigs[rigId] = rig;
  writeStore(store);
  return rig;
}

export function devUpdateRig(params: {
  customerId: string;
  rigId: string;
  rigName?: string;
  location?: string;
  status?: "unpaired" | "inactive";
}): Rig | null {
  const store = readStore();
  const rig = store.rigs[params.rigId];
  if (!rig || rig.customerId !== params.customerId) return null;

  if (params.status === "inactive" || params.status === "unpaired") {
    for (const devId of rig.deviceIds ?? []) {
      if (store.devices[devId]) {
        store.devices[devId] = {
          ...store.devices[devId]!,
          pairingStatus: "revoked",
        };
      }
    }
  }

  const updated: Rig = {
    ...rig,
    ...(params.rigName ? { rigName: params.rigName } : {}),
    ...(params.location ? { location: params.location } : {}),
    ...(params.status
      ? {
          status: params.status,
          ...(params.status === "inactive" || params.status === "unpaired"
            ? { deviceIds: [] }
            : {}),
        }
      : {}),
  };
  store.rigs[params.rigId] = updated;
  writeStore(store);
  return updated;
}

type SignedDevPairingPayload = [
  customerId: string,
  rigId: string,
  expiresAtEpochSec: number,
  nonceHex: string,
  rigName: string,
  location: string,
];

function createSignedDevPairingToken(
  payload: SignedDevPairingPayload
): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", DEV_TOKEN_SECRET)
    .update(encoded)
    .digest("base64url")
    .slice(0, 16);
  return `RRP-${encoded}.${sig}`;
}

function verifySignedDevPairingToken(rawToken: string): {
  customerId: string;
  rigId: string;
  expiresAt: string;
  rigName: string;
  location: string;
} | null {
  if (!rawToken.startsWith("RRP-")) return null;
  const body = rawToken.slice(4);
  const dotIdx = body.lastIndexOf(".");
  if (dotIdx <= 0) return null;

  const encoded = body.slice(0, dotIdx);
  const sig = body.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", DEV_TOKEN_SECRET)
    .update(encoded)
    .digest("base64url")
    .slice(0, 16);
  if (sig.length !== expectedSig.length) return null;
  if (
    !crypto.timingSafeEqual(
      Buffer.from(sig, "utf-8"),
      Buffer.from(expectedSig, "utf-8")
    )
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as unknown;
    if (!Array.isArray(parsed) || parsed.length < 6) return null;
    const [customerId, rigId, expiresAtEpochSec, nonceHex, rigName, location] =
      parsed;
    if (
      typeof customerId !== "string" ||
      typeof rigId !== "string" ||
      typeof expiresAtEpochSec !== "number" ||
      typeof nonceHex !== "string" ||
      typeof rigName !== "string" ||
      typeof location !== "string"
    ) {
      return null;
    }
    return {
      customerId,
      rigId,
      expiresAt: new Date(expiresAtEpochSec * 1000).toISOString(),
      rigName,
      location,
    };
  } catch {
    return null;
  }
}

export function devCreatePairingToken(params: {
  customerId: string;
  rigId: string;
  actorUserId: string;
  ttlSeconds: number;
}): { rawToken: string; expiresAt: string } {
  const store = readStore();
  const rig = store.rigs[params.rigId];
  if (!rig || rig.customerId !== params.customerId) {
    throw new Error("RIG_NOT_FOUND");
  }
  if (rig.status === "inactive") {
    throw new Error("RIG_INACTIVE");
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + params.ttlSeconds * 1000).toISOString();
  const expiresAtEpochSec = Math.floor(Date.parse(expiresAt) / 1000);
  const nonceHex = crypto.randomBytes(4).toString("hex");
  const rawToken = createSignedDevPairingToken([
    params.customerId,
    params.rigId,
    expiresAtEpochSec,
    nonceHex,
    rig.rigName.slice(0, 40),
    rig.location.slice(0, 40),
  ]);
  const tokenHash = hashPairingToken(rawToken);

  store.pairingTokens[tokenHash] = {
    tokenHash,
    customerId: params.customerId,
    rigId: params.rigId,
    expiresAt,
    usedAt: null,
    pairedDeviceId: null,
    createdByUserId: params.actorUserId,
    createdAt: now.toISOString(),
  };

  writeStore(store);
  return { rawToken, expiresAt };
}

export function devPairDeviceWithToken(params: {
  rawToken: string;
  actorCustomerId: string;
  actorUserId?: string;
  deviceType: DeviceType;
  deviceLabel?: string;
  cameraAngle?: string;
}): { device: Device; rig: Rig; siblingDevices: Device[] } {
  const store = readStore();
  const trimmedToken = params.rawToken.trim();
  const tokenHash = hashPairingToken(trimmedToken);
  let tokenRec = store.pairingTokens[tokenHash];

  if (!tokenRec) {
    const signed = verifySignedDevPairingToken(trimmedToken);
    if (!signed) {
      throw new Error("PAIR_TOKEN_INVALID");
    }
    const nowIso = new Date().toISOString();
    tokenRec = {
      tokenHash,
      customerId: signed.customerId,
      rigId: signed.rigId,
      expiresAt: signed.expiresAt,
      usedAt: null,
      pairedDeviceId: null,
      createdByUserId: params.actorUserId ?? "signed_token",
      createdAt: nowIso,
    };
    if (!store.rigs[signed.rigId]) {
      store.rigs[signed.rigId] = {
        rigId: signed.rigId,
        customerId: signed.customerId,
        rigName: signed.rigName,
        location: signed.location,
        deviceIds: [],
        status: "paired",
        createdAt: nowIso,
      };
    }
  }
  if (tokenRec.customerId !== params.actorCustomerId) {
    throw new Error("PAIR_TOKEN_CROSS_TENANT");
  }
  if (tokenRec.usedAt !== null) {
    throw new Error("PAIR_TOKEN_ALREADY_USED");
  }
  if (Date.parse(tokenRec.expiresAt) <= Date.now()) {
    throw new Error("PAIR_TOKEN_EXPIRED");
  }

  const rig = store.rigs[tokenRec.rigId];
  if (!rig || rig.customerId !== params.actorCustomerId) {
    throw new Error("RIG_NOT_FOUND");
  }
  if (rig.status === "inactive") {
    throw new Error("RIG_INACTIVE");
  }

  const now = new Date().toISOString();
  const existingIds = Array.isArray(rig.deviceIds) ? rig.deviceIds : [];
  const angleNumber = existingIds.length + 1;

  const deviceId = `dev_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const device: Device = {
    deviceId,
    customerId: params.actorCustomerId,
    rigId: rig.rigId,
    deviceType: params.deviceType,
    deviceLabel:
      params.deviceLabel?.trim() ||
      (params.deviceType === "smart_glasses"
        ? `Smart Glasses #${angleNumber}`
        : `Mobile HUD #${angleNumber}`),
    cameraAngle: params.cameraAngle?.trim() || `Camera Angle ${angleNumber}`,
    pairingStatus: "paired",
    pairedByUserId: params.actorUserId,
    lastConnectedAt: now,
    createdAt: now,
  };

  const updatedRig: Rig = {
    ...rig,
    deviceIds: [...existingIds, deviceId],
    status: "paired",
  };

  store.devices[deviceId] = device;
  store.rigs[rig.rigId] = updatedRig;
  store.pairingTokens[tokenHash] = {
    ...tokenRec,
    usedAt: now,
    pairedDeviceId: deviceId,
  };

  writeStore(store);
  return {
    device,
    rig: updatedRig,
    siblingDevices: getActiveDevicesForRig(store, params.actorCustomerId, updatedRig),
  };
}

export function devRevokeDevice(params: {
  customerId: string;
  deviceId: string;
}): { device: Device; rig: Rig } | null {
  const store = readStore();
  const device = store.devices[params.deviceId];
  if (!device || device.customerId !== params.customerId) return null;

  const updatedDevice: Device = {
    ...device,
    pairingStatus: "revoked",
  };
  store.devices[params.deviceId] = updatedDevice;

  const rig = store.rigs[device.rigId];
  if (!rig || rig.customerId !== params.customerId) {
    writeStore(store);
    return null;
  }

  const remainingIds = (rig.deviceIds ?? []).filter(
    (id) => id !== params.deviceId
  );
  const updatedRig: Rig = {
    ...rig,
    deviceIds: remainingIds,
    status:
      rig.status === "inactive"
        ? "inactive"
        : remainingIds.length > 0
          ? "paired"
          : "unpaired",
  };
  store.rigs[rig.rigId] = updatedRig;

  // Cancel any unaccepted Requested sessions queued by this revoked device
  const now = new Date().toISOString();
  for (const [sessId, sess] of Object.entries(store.sessions)) {
    if (
      sess.customerId === params.customerId &&
      sess.deviceId === params.deviceId &&
      sess.status === "Requested"
    ) {
      store.sessions[sessId] = {
        ...sess,
        status: "Cancelled",
        cancelledAt: now,
        failureReason: "Device removed by administrator",
      };
    }
  }

  writeStore(store);
  return { device: updatedDevice, rig: updatedRig };
}

export function devGetDeviceWithRig(
  customerId: string,
  deviceId: string
): { device: Device; rig: Rig; siblingDevices: Device[] } | null {
  const store = readStore();
  const device = store.devices[deviceId];
  if (!device || device.customerId !== customerId) return null;
  const rig = store.rigs[device.rigId];
  if (!rig || rig.customerId !== customerId) return null;
  return {
    device,
    rig,
    siblingDevices: getActiveDevicesForRig(store, customerId, rig),
  };
}


const OPEN_SESSION_STATUSES = new Set([
  "Requested",
  "Accepted",
  "Connecting",
  "Active",
  "Paused",
  "Reconnecting",
]);

export function devCreateSessionRequest(params: {
  customerId: string;
  rigId: string;
  deviceId: string;
  technicianId: string;
  technicianName: string;
  requirePairedByUser?: boolean;
  issueSummary: string;
  currency: string;
}): SessionRecord {
  const store = readStore();
  const customer = store.customers[params.customerId];
  const rig = store.rigs[params.rigId];
  const device = store.devices[params.deviceId];

  if (!customer || !rig || rig.customerId !== params.customerId) {
    throw new Error("RIG_NOT_FOUND");
  }
  if (!device || device.customerId !== params.customerId || device.rigId !== rig.rigId) {
    throw new Error("DEVICE_NOT_FOUND");
  }
  if (device.pairingStatus !== "paired" || rig.status !== "paired") {
    throw new Error("DEVICE_NOT_PAIRED");
  }
  if (params.requirePairedByUser && device.pairedByUserId !== params.technicianId) {
    throw new Error("DEVICE_NOT_PAIRED");
  }

  // Idempotency: return existing open session for this device
  const existing = Object.values(store.sessions).find(
    (s) =>
      s.customerId === params.customerId &&
      s.deviceId === params.deviceId &&
      OPEN_SESSION_STATUSES.has(s.status)
  );
  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const sessionId = `sess_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const session: SessionRecord = {
    sessionId,
    customerId: params.customerId,
    companyName: customer.companyName,
    rigId: rig.rigId,
    rigName: rig.rigName,
    location: rig.location,
    deviceId: device.deviceId,
    deviceLabel: device.deviceLabel,
    cameraAngle: device.cameraAngle,
    technicianId: params.technicianId,
    technicianName: params.technicianName,
    expertId: null,
    expertName: null,
    issueSummary: params.issueSummary,
    livekitRoomName: null,
    status: "Requested",
    requestedAt: now,
    acceptedAt: null,
    expertJoinedAt: null,
    endedAt: null,
    cancelledAt: null,
    failureReason: null,
    rating: null,
    technicianJoinedAt: null,
    lastTechnicianHeartbeatAt: null,
    lastExpertHeartbeatAt: null,
    reconnectingSince: null,
    emergencyActivatedAt: null,
    emergencyReason: null,
    emergencyAuthorizedBy: null,
    finalizedAt: null,
    totalBillableSeconds: 0,
    billableMinutes: 0,
    planMinutesUsed: 0,
    extraCreditMinutesUsed: 0,
    overageMinutes: 0,
    overageCostCents: 0,
    totalCostCents: 0,
    currency: params.currency,
  };

  store.sessions[sessionId] = session;
  writeStore(store);
  return session;
}

export function devListSessionsForActor(params: {
  customerId: string;
  role: Role;
  assignedRigId?: string | null;
}): SessionRecord[] {
  const store = readStore();
  const all = Object.values(store.sessions);
  const filtered =
    params.role === "remote_expert" || params.role === "platform_admin"
      ? all
      : params.role === "rig_supervisor"
        ? all.filter(
            (s) =>
              s.customerId === params.customerId &&
              Boolean(params.assignedRigId && s.rigId === params.assignedRigId)
          )
        : all.filter((s) => s.customerId === params.customerId);

  return filtered.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

export function devGetSessionById(sessionId: string): SessionRecord | null {
  const store = readStore();
  return store.sessions[sessionId] ?? null;
}

export function devAcceptSession(params: {
  sessionId: string;
  expertId: string;
  expertName: string;
}): SessionRecord {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) {
    throw new Error("SESSION_NOT_FOUND");
  }
  if (session.status === "Accepted" && session.expertId === params.expertId) {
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
    expertId: params.expertId,
    expertName: params.expertName,
    acceptedAt: now,
    livekitRoomName: `rr-session-${session.sessionId}`,
  };
  store.sessions[session.sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devMarkSessionConnecting(sessionId: string): SessionRecord {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "Connecting" || session.status === "Active") {
    return session;
  }
  assertSessionTransition(session.status, "Connecting");
  const updated: SessionRecord = {
    ...session,
    status: "Connecting",
  };
  store.sessions[sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devCancelOrRejectSession(params: {
  sessionId: string;
  reason?: string;
}): SessionRecord {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "Cancelled") return session;

  assertSessionTransition(session.status, "Cancelled");
  const updated: SessionRecord = {
    ...session,
    status: "Cancelled",
    cancelledAt: new Date().toISOString(),
    failureReason: params.reason ?? null,
  };
  store.sessions[params.sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devEndSessionPreBilling(sessionId: string): SessionRecord {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "Ended" || session.status === "Finalized") {
    return session;
  }
  if (session.status === "Requested" || session.status === "Accepted") {
    assertSessionTransition(session.status, "Cancelled");
    const cancelled: SessionRecord = {
      ...session,
      status: "Cancelled",
      cancelledAt: new Date().toISOString(),
    };
    store.sessions[sessionId] = cancelled;
    writeStore(store);
    return cancelled;
  }

  assertSessionTransition(session.status, "Ended");
  const updated: SessionRecord = {
    ...session,
    status: "Ended",
    endedAt: new Date().toISOString(),
  };
  store.sessions[sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devRateSession(params: {
  sessionId: string;
  customerId: string;
  stars: 1 | 2 | 3 | 4 | 5;
  comment: string;
  ratedByUserId: string;
  ratedByName: string;
}): SessionRecord {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.customerId !== params.customerId) {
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
    stars: params.stars,
    comment: params.comment,
    ratedByUserId: params.ratedByUserId,
    ratedByName: params.ratedByName,
    ratedAt: new Date().toISOString(),
  };

  const updated: SessionRecord = {
    ...session,
    rating,
  };
  store.sessions[params.sessionId] = updated;
  writeStore(store);
  return updated;
}


function getDeviceRates(device: Device | undefined): {
  standardRatePerMinuteCents: number;
  emergencyRatePerMinuteCents: number;
} {
  const tier = device?.planTier ?? "pack_10h";
  const plan = DEVICE_PLAN_CATALOG[tier] ?? DEVICE_PLAN_CATALOG.pack_10h;
  return {
    standardRatePerMinuteCents: plan.standardRatePerMinuteCents,
    emergencyRatePerMinuteCents: plan.emergencyRatePerMinuteCents,
  };
}

function summarizeDeviceFromStore(
  store: LocalDevStoreData,
  customerId: string,
  deviceId: string
): DeviceHoursSummary {
  const nowMs = Date.now();
  const device = store.devices[deviceId];
  let planMinutesRemaining = 0;
  let rolloverMinutesRemaining = 0;
  let extraCreditMinutesRemaining = 0;

  for (const b of Object.values(store.creditBuckets)) {
    if (b.customerId !== customerId || b.deviceId !== deviceId) continue;
    if (b.remainingMinutes <= 0) continue;
    if (b.expiresAt && Date.parse(b.expiresAt) <= nowMs) continue;

    if (b.source === "plan_monthly") {
      planMinutesRemaining += b.remainingMinutes;
    } else if (b.source === "plan_rollover") {
      rolloverMinutesRemaining += b.remainingMinutes;
    } else if (b.source === "extra_credit") {
      extraCreditMinutesRemaining += b.remainingMinutes;
    }
  }

  const pendingOverageMinutes = store.creditLedger
    .filter(
      (e) =>
        e.customerId === customerId &&
        e.deviceId === deviceId &&
        e.transactionType === "overage"
    )
    .reduce((sum, e) => sum + e.minutes, 0);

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

export function devGetDeviceHoursSummary(
  customerId: string,
  deviceId: string
): DeviceHoursSummary {
  const store = readStore();
  return summarizeDeviceFromStore(store, customerId, deviceId);
}

export function devListCustomerDeviceSummaries(customerId: string): Array<{
  device: Device;
  rig: Rig | null;
  summary: DeviceHoursSummary;
}> {
  const store = readStore();
  return Object.values(store.devices)
    .filter((d) => d.customerId === customerId && d.pairingStatus === "paired")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((device) => ({
      device,
      rig: store.rigs[device.rigId] ?? null,
      summary: summarizeDeviceFromStore(store, customerId, device.deviceId),
    }));
}

export function devListCreditLedger(
  customerId: string,
  deviceId?: string
): CreditLedgerEntry[] {
  const store = readStore();
  return store.creditLedger
    .filter(
      (e) =>
        e.customerId === customerId &&
        (!deviceId || e.deviceId === deviceId)
    )
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function devGrantDeviceHoursBucket(params: {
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
}): { bucket: CreditBucket; summary: DeviceHoursSummary } {
  const store = readStore();
  const device = store.devices[params.deviceId];
  if (!device || device.customerId !== params.customerId) {
    throw new Error("DEVICE_NOT_FOUND");
  }

  // Idempotent by referenceId
  const existing = Object.values(store.creditBuckets).find(
    (b) =>
      b.customerId === params.customerId &&
      b.deviceId === params.deviceId &&
      b.referenceId === params.referenceId
  );
  if (existing) {
    return {
      bucket: existing,
      summary: summarizeDeviceFromStore(store, params.customerId, params.deviceId),
    };
  }

  const now = new Date().toISOString();
  const bucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const bucket: CreditBucket = {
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

  store.creditBuckets[bucketId] = bucket;

  if (params.planTier || params.subscriptionStatus || params.stripeSubscriptionId) {
    store.devices[params.deviceId] = {
      ...device,
      ...(params.planTier ? { planTier: params.planTier } : {}),
      ...(params.subscriptionStatus
        ? { subscriptionStatus: params.subscriptionStatus }
        : {}),
      ...(params.stripeSubscriptionId
        ? { stripeSubscriptionId: params.stripeSubscriptionId }
        : {}),
    };
  }

  const entry: CreditLedgerEntry = {
    entryId: `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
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
  store.creditLedger.push(entry);

  writeStore(store);
  return {
    bucket,
    summary: summarizeDeviceFromStore(store, params.customerId, params.deviceId),
  };
}

export function devCreateHourTopupRequest(params: {
  customerId: string;
  rigId: string;
  deviceId: string;
  requestedHours: number;
  note: string;
  requestedByUserId: string;
  requestedByName: string;
}): HourTopupRequest {
  const store = readStore();
  const rig = store.rigs[params.rigId];
  const device = store.devices[params.deviceId];
  if (!rig || rig.customerId !== params.customerId) {
    throw new Error("RIG_NOT_FOUND");
  }
  if (!device || device.customerId !== params.customerId || device.rigId !== rig.rigId) {
    throw new Error("DEVICE_NOT_FOUND");
  }

  const requestId = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const reqRecord: HourTopupRequest = {
    requestId,
    customerId: params.customerId,
    rigId: rig.rigId,
    rigName: rig.rigName,
    deviceId: device.deviceId,
    deviceLabel: device.deviceLabel,
    cameraAngle: device.cameraAngle,
    requestedHours: params.requestedHours,
    note: params.note,
    status: "pending",
    requestedByUserId: params.requestedByUserId,
    requestedByName: params.requestedByName,
    reviewedByUserId: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: new Date().toISOString(),
  };

  store.topupRequests[requestId] = reqRecord;
  writeStore(store);
  return reqRecord;
}

export function devListHourTopupRequests(customerId: string): HourTopupRequest[] {
  const store = readStore();
  return Object.values(store.topupRequests)
    .filter((r) => r.customerId === customerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function devReviewHourTopupRequest(params: {
  customerId: string;
  requestId: string;
  action: "approve" | "reject";
  reviewedByUserId: string;
  reviewedByName: string;
}): HourTopupRequest {
  const store = readStore();
  const rec = store.topupRequests[params.requestId];
  if (!rec || rec.customerId !== params.customerId) {
    throw new Error("TOPUP_REQUEST_NOT_FOUND");
  }
  if (rec.status !== "pending") {
    return rec;
  }

  const updated: HourTopupRequest = {
    ...rec,
    status: params.action === "approve" ? "approved" : "rejected",
    reviewedByUserId: params.reviewedByUserId,
    reviewedByName: params.reviewedByName,
    reviewedAt: new Date().toISOString(),
  };
  store.topupRequests[params.requestId] = updated;
  writeStore(store);
  return updated;
}

export function devFulfillHourTopupRequest(params: {
  customerId: string;
  requestId: string;
  fulfilledByUserId?: string;
  fulfilledByName?: string;
}): HourTopupRequest | null {
  const store = readStore();
  const rec = store.topupRequests[params.requestId];
  if (!rec || rec.customerId !== params.customerId) return null;
  const now = new Date().toISOString();
  const updated: HourTopupRequest = {
    ...rec,
    status: "fulfilled",
    reviewedByUserId: rec.reviewedByUserId ?? params.fulfilledByUserId ?? null,
    reviewedByName: rec.reviewedByName ?? params.fulfilledByName ?? null,
    reviewedAt: rec.reviewedAt ?? now,
  };
  store.topupRequests[params.requestId] = updated;
  writeStore(store);
  return updated;
}

export function devRolloverAndRenewDeviceMonthlyPlan(params: {
  customerId: string;
  deviceId: string;
  planTier: DevicePlanTier;
  invoiceId: string;
  amountCents: number;
  currency: string;
  monthlyPeriodEndIso: string;
  rolloverExpiryDays: number;
}): DeviceHoursSummary {
  const store = readStore();
  const device = store.devices[params.deviceId];
  if (!device || device.customerId !== params.customerId) {
    throw new Error("DEVICE_NOT_FOUND");
  }

  // Idempotent by invoiceId
  const alreadyRenewed = Object.values(store.creditBuckets).some(
    (b) =>
      b.customerId === params.customerId &&
      b.deviceId === params.deviceId &&
      b.referenceId === params.invoiceId
  );
  if (alreadyRenewed) {
    return summarizeDeviceFromStore(store, params.customerId, params.deviceId);
  }

  const now = new Date().toISOString();
  const rolloverExpIso = new Date(
    Date.now() + params.rolloverExpiryDays * 86_400_000
  ).toISOString();

  // Carry forward remaining minutes from previous plan_monthly buckets into 90-day rollover buckets
  for (const [bId, b] of Object.entries(store.creditBuckets)) {
    if (
      b.customerId === params.customerId &&
      b.deviceId === params.deviceId &&
      b.source === "plan_monthly" &&
      b.remainingMinutes > 0
    ) {
      const rolloverMins = b.remainingMinutes;
      store.creditBuckets[bId] = { ...b, remainingMinutes: 0 };

      const rollBucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      store.creditBuckets[rollBucketId] = {
        bucketId: rollBucketId,
        customerId: params.customerId,
        deviceId: params.deviceId,
        source: "plan_rollover",
        grantedMinutes: rolloverMins,
        remainingMinutes: rolloverMins,
        expiresAt: rolloverExpIso,
        referenceId: `${params.invoiceId}_roll_${bId}`,
        createdAt: now,
      };
      store.creditLedger.push({
        entryId: `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
        customerId: params.customerId,
        deviceId: params.deviceId,
        sessionId: null,
        transactionType: "rollover",
        bucketSource: "plan_rollover",
        minutes: rolloverMins,
        amountCents: 0,
        currency: params.currency,
        timestamp: now,
        referenceId: params.invoiceId,
        note: `Carried forward unused plan minutes (90d expiry)`,
      });
    }
  }

  const plan = DEVICE_PLAN_CATALOG[params.planTier];
  const newBucketId = `bkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  store.creditBuckets[newBucketId] = {
    bucketId: newBucketId,
    customerId: params.customerId,
    deviceId: params.deviceId,
    source: "plan_monthly",
    grantedMinutes: plan.includedMinutes,
    remainingMinutes: plan.includedMinutes,
    expiresAt: params.monthlyPeriodEndIso,
    referenceId: params.invoiceId,
    createdAt: now,
  };
  store.creditLedger.push({
    entryId: `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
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
  });

  store.devices[params.deviceId] = {
    ...device,
    planTier: params.planTier,
    subscriptionStatus: "active",
  };

  writeStore(store);
  return summarizeDeviceFromStore(store, params.customerId, params.deviceId);
}

function getSessionIntervals(
  store: LocalDevStoreData,
  sessionId: string
): UsageInterval[] {
  return Object.values(store.usageIntervals)
    .filter((i) => i.sessionId === sessionId)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function closeOpenSessionIntervals(
  store: LocalDevStoreData,
  sessionId: string,
  endIso: string,
  reason: "pause" | "disconnect" | "end"
): void {
  for (const [id, interval] of Object.entries(store.usageIntervals)) {
    if (interval.sessionId === sessionId && interval.endTime === null) {
      store.usageIntervals[id] = {
        ...interval,
        endTime: endIso,
        closedReason: reason,
      };
    }
  }
}

export function devConfirmParticipantConnected(params: {
  sessionId: string;
  party: "technician" | "expert";
}): SessionRecord {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");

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
    ...(params.party === "technician"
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

  // Dual-party confirmation rule: billable clock starts ONLY when BOTH are connected
  if (
    updated.technicianJoinedAt &&
    updated.expertJoinedAt &&
    (updated.status === "Connecting" || updated.status === "Reconnecting")
  ) {
    assertSessionTransition(updated.status, "Active");
    updated = {
      ...updated,
      status: "Active",
      reconnectingSince: null,
    };

    const hasOpen = getSessionIntervals(store, session.sessionId).some(
      (i) => i.endTime === null
    );
    if (!hasOpen) {
      const intervalId = `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      store.usageIntervals[intervalId] = {
        intervalId,
        sessionId: session.sessionId,
        customerId: session.customerId,
        deviceId: session.deviceId,
        startTime: now,
        endTime: null,
        closedReason: null,
      };
    }
  }

  store.sessions[session.sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devPauseActiveSession(sessionId: string): SessionRecord {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "Paused") return session;

  assertSessionTransition(session.status, "Paused");
  const now = new Date().toISOString();
  closeOpenSessionIntervals(store, sessionId, now, "pause");

  const updated: SessionRecord = {
    ...session,
    status: "Paused",
  };
  store.sessions[sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devResumePausedSession(sessionId: string): SessionRecord {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "Active") return session;

  assertSessionTransition(session.status, "Active");
  const now = new Date().toISOString();
  const hasOpen = getSessionIntervals(store, sessionId).some(
    (i) => i.endTime === null
  );
  if (!hasOpen) {
    const intervalId = `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    store.usageIntervals[intervalId] = {
      intervalId,
      sessionId,
      customerId: session.customerId,
      deviceId: session.deviceId,
      startTime: now,
      endTime: null,
      closedReason: null,
    };
  }

  const updated: SessionRecord = {
    ...session,
    status: "Active",
    reconnectingSince: null,
  };
  store.sessions[sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devRecordSessionHeartbeat(params: {
  sessionId: string;
  party: "technician" | "expert";
}): SessionRecord {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const graceSeconds = getServerEnv().RECONNECT_GRACE_SECONDS;

  let updated: SessionRecord = {
    ...session,
    ...(params.party === "technician"
      ? { lastTechnicianHeartbeatAt: now }
      : { lastExpertHeartbeatAt: now }),
  };

  if (updated.status === "Reconnecting") {
    const otherHb =
      params.party === "technician"
        ? updated.lastExpertHeartbeatAt
        : updated.lastTechnicianHeartbeatAt;
    if (otherHb && nowMs - Date.parse(otherHb) <= 35_000) {
      assertSessionTransition("Reconnecting", "Active");
      updated = { ...updated, status: "Active", reconnectingSince: null };
      const hasOpen = getSessionIntervals(store, session.sessionId).some(
        (i) => i.endTime === null
      );
      if (!hasOpen) {
        const intervalId = `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
        store.usageIntervals[intervalId] = {
          intervalId,
          sessionId: session.sessionId,
          customerId: session.customerId,
          deviceId: session.deviceId,
          startTime: now,
          endTime: null,
          closedReason: null,
        };
      }
    } else if (
      updated.reconnectingSince &&
      nowMs - Date.parse(updated.reconnectingSince) > graceSeconds * 1000
    ) {
      store.sessions[session.sessionId] = updated;
      writeStore(store);
      return devEndAndFinalizeSession(session.sessionId);
    }
  } else if (updated.status === "Active") {
    const otherHb =
      params.party === "technician"
        ? updated.lastExpertHeartbeatAt
        : updated.lastTechnicianHeartbeatAt;
    if (otherHb && nowMs - Date.parse(otherHb) > 35_000) {
      assertSessionTransition("Active", "Reconnecting");
      closeOpenSessionIntervals(store, session.sessionId, now, "disconnect");
      updated = {
        ...updated,
        status: "Reconnecting",
        reconnectingSince: now,
      };
    }
  }

  store.sessions[session.sessionId] = updated;
  writeStore(store);
  return updated;
}

export function devFlagSessionEmergency(params: {
  sessionId: string;
  actorUserId: string;
  actorRole: Role;
  reason: string;
}): { session: SessionRecord; audit: EmergencyAuditEntry } {
  const store = readStore();
  const session = store.sessions[params.sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const customer = store.customers[session.customerId];
  if (!customer) throw new Error("TENANT_NOT_FOUND");

  const now = new Date().toISOString();
  const allowed =
    params.actorRole === "platform_admin" ||
    customer.emergencyPolicy.allowedRoles.includes(params.actorRole);

  const audit: EmergencyAuditEntry = {
    auditId: `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    customerId: session.customerId,
    sessionId: session.sessionId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    authorized: allowed,
    reason: params.reason,
    previousRateType: session.emergencyActivatedAt ? "emergency" : "standard",
    newRateType: allowed ? "emergency" : "standard",
    policyVersion: customer.emergencyPolicy.policyVersion,
    timestamp: now,
  };
  store.emergencyAuditLogs.push(audit);

  if (!allowed) {
    writeStore(store);
    throw new Error("EMERGENCY_UNAUTHORIZED");
  }

  if (session.emergencyActivatedAt) {
    writeStore(store);
    return { session, audit };
  }

  const actor = store.users[params.actorUserId];
  const updated: SessionRecord = {
    ...session,
    emergencyActivatedAt: now,
    emergencyReason: params.reason,
    emergencyAuthorizedBy: actor?.name ?? params.actorUserId,
  };
  store.sessions[session.sessionId] = updated;
  writeStore(store);
  return { session: updated, audit };
}

export function devEndAndFinalizeSession(sessionId: string): SessionRecord {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");

  if (session.status === "Finalized" || session.status === "Invoiced") {
    return session;
  }

  const now = new Date().toISOString();
  if (session.status === "Requested" || session.status === "Accepted") {
    assertSessionTransition(session.status, "Cancelled");
    const cancelled: SessionRecord = {
      ...session,
      status: "Cancelled",
      cancelledAt: now,
    };
    store.sessions[sessionId] = cancelled;
    writeStore(store);
    return cancelled;
  }

  closeOpenSessionIntervals(store, sessionId, now, "end");
  const intervals = getSessionIntervals(store, sessionId);
  const env = getServerEnv();
  const device = store.devices[session.deviceId];
  const rates = getDeviceRates(device);

  const pricing = calculateSessionPricing({
    intervals: intervals.map((i) => ({
      startTimeIso: i.startTime,
      endTimeIso: i.endTime ?? now,
    })),
    config: {
      afterHoursUtcStart: env.AFTER_HOURS_UTC_START,
      afterHoursUtcEnd: env.AFTER_HOURS_UTC_END,
      standardRatePerMinuteCents: rates.standardRatePerMinuteCents,
      emergencyRatePerMinuteCents: rates.emergencyRatePerMinuteCents,
      currency: session.currency,
    },
    manualEmergencyActivatedAtIso: session.emergencyActivatedAt,
    referenceNowIso: now,
    isFinalized: true,
  });

  // Persist immutable billingSegments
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
    store.billingSegments[segId] = segRec;
  }

  // Consume device credits idempotently: Plan Hours (rollover -> monthly) first, then Extra Credits, then Overage
  let planMinutesUsed = 0;
  let extraCreditMinutesUsed = 0;
  let overageMinutes = 0;
  let overageCostCents = 0;

  const alreadyConsumed = store.creditLedger.some(
    (e) =>
      e.sessionId === sessionId &&
      (e.transactionType === "consume" || e.transactionType === "overage")
  );

  if (!alreadyConsumed && pricing.totalCreditMinutesRequired > 0) {
    let remainingToDeduct = pricing.totalCreditMinutesRequired;
    const nowMs = Date.now();

    const buckets = Object.values(store.creditBuckets).filter(
      (b) =>
        b.customerId === session.customerId &&
        b.deviceId === session.deviceId &&
        b.remainingMinutes > 0 &&
        (!b.expiresAt || Date.parse(b.expiresAt) > nowMs)
    );

    const priorityOrder = (src: CreditBucket["source"]) =>
      src === "plan_rollover" ? 0 : src === "plan_monthly" ? 1 : 2;

    buckets.sort((a, b) => {
      const pDiff = priorityOrder(a.source) - priorityOrder(b.source);
      if (pDiff !== 0) return pDiff;
      if (a.expiresAt && b.expiresAt) {
        return a.expiresAt.localeCompare(b.expiresAt);
      }
      return a.createdAt.localeCompare(b.createdAt);
    });

    for (const bucket of buckets) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(bucket.remainingMinutes, remainingToDeduct);
      store.creditBuckets[bucket.bucketId] = {
        ...bucket,
        remainingMinutes: bucket.remainingMinutes - take,
      };
      remainingToDeduct -= take;

      if (bucket.source === "extra_credit") {
        extraCreditMinutesUsed += take;
      } else {
        planMinutesUsed += take;
      }

      store.creditLedger.push({
        entryId: `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
        customerId: session.customerId,
        deviceId: session.deviceId,
        sessionId,
        transactionType: "consume",
        bucketSource: bucket.source,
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
      // Overage billed at standard base unit per credit-minute (since emergency already counted 2x credit-minutes)
      overageCostCents = overageMinutes * rates.standardRatePerMinuteCents;

      store.creditLedger.push({
        entryId: `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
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
        note: `Metered overage accrued after device hours reached zero`,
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

  store.sessions[sessionId] = finalized;
  writeStore(store);
  return finalized;
}

export function devGetSessionCostEstimate(sessionId: string) {
  const store = readStore();
  const session = store.sessions[sessionId];
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const now = new Date().toISOString();
  const intervals = getSessionIntervals(store, sessionId);
  const env = getServerEnv();
  const device = store.devices[session.deviceId];
  const rates = getDeviceRates(device);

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
      standardRatePerMinuteCents: rates.standardRatePerMinuteCents,
      emergencyRatePerMinuteCents: rates.emergencyRatePerMinuteCents,
      currency: session.currency,
    },
    manualEmergencyActivatedAtIso: session.emergencyActivatedAt,
    referenceNowIso: now,
    isFinalized,
  });

  const deviceWallet = summarizeDeviceFromStore(
    store,
    session.customerId,
    session.deviceId
  );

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
