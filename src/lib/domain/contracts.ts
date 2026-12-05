import { z } from "zod";

export const ROLES = [
  "technician",
  "remote_expert",
  "rig_supervisor",
  "customer_billing_admin",
  "platform_admin",
] as const;

export type Role = (typeof ROLES)[number];
export const RoleSchema = z.enum(ROLES);

export const ROLE_LABELS: Record<Role, string> = {
  technician: "Rig Technician",
  remote_expert: "Remote Expert",
  rig_supervisor: "Rig Supervisor",
  customer_billing_admin: "Billing Admin",
  platform_admin: "Platform Admin",
};

export const SESSION_STATUSES = [
  "Requested",
  "Accepted",
  "Connecting",
  "Active",
  "Paused",
  "Reconnecting",
  "Ended",
  "Finalized",
  "Invoiced",
  "Cancelled",
  "Failed",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];
export const SessionStatusSchema = z.enum(SESSION_STATUSES);

export const RATE_TYPES = ["standard", "emergency"] as const;
export type RateType = (typeof RATE_TYPES)[number];
export const RateTypeSchema = z.enum(RATE_TYPES);

export const BILLING_STATUSES = [
  "unsubscribed",
  "trialing",
  "active",
  "past_due",
  "canceled",
] as const;
export type BillingStatus = (typeof BILLING_STATUSES)[number];

export const CurrencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const PlanTierSchema = z.enum(["starter", "professional", "enterprise"]);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export interface EmergencyPolicy {
  allowedRoles: Role[];
  requireSupervisorApproval: boolean;
  policyVersion: number;
  updatedAt: string;
  updatedByUserId: string;
}

export interface BillingAddress {
  name: string;
  line1: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
}

export interface Customer {
  customerId: string;
  companyName: string;
  country: string;
  orgType?: "customer" | "service_provider";
  stripeCustomerId: string | null;
  stripeTestClockId?: string | null;
  testClockFrozenTime?: number | null;
  taxIdValue?: string | null;
  taxIdType?: string | null;
  subscriptionId: string | null;
  planTier: PlanTier | null;
  billingStatus: BillingStatus;
  billingAddress?: BillingAddress | null;
  emergencyPolicy: EmergencyPolicy;
  createdAt: string;
}

export interface StripeWebhookEventRecord {
  eventId: string;
  type: string;
  customerId?: string | null;
  processedAt: string;
}

export interface SyncedInvoiceRecord {
  invoiceId: string;
  customerId: string;
  stripeCustomerId: string;
  number: string | null;
  status: string | null;
  billingReason: string | null;
  currency: CurrencyCode;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  periodStartIso: string;
  periodEndIso: string;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
  description: string | null;
  taxIdValue?: string | null;
  countryCode?: string | null;
  paidAt?: string | null;
  failedReason?: string | null;
  createdAt: string;
}

export interface UserProfile {
  userId: string;
  customerId: string;
  name: string;
  email: string;
  role: Role;
  assignedRigId?: string | null;
  permissions: string[];
  active: boolean;
  createdAt: string;
}

export interface Rig {
  rigId: string;
  customerId: string;
  rigName: string;
  location: string;
  deviceIds: string[];
  status: "unpaired" | "paired" | "inactive";
  createdAt: string;
}

export type DeviceType = "smart_glasses" | "mobile_web";

export type DevicePlanTier = "pack_10h" | "pack_25h" | "pack_50h";
export type CreditPackTier = "credit_3h" | "credit_10h" | "credit_15h";

export interface Device {
  deviceId: string;
  customerId: string;
  rigId: string;
  deviceType: DeviceType;
  deviceLabel: string;
  cameraAngle: string;
  pairingStatus: "paired" | "revoked";
  pairedByUserId?: string;
  planTier?: DevicePlanTier | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: BillingStatus;
  lastConnectedAt: string | null;
  createdAt: string;
}

export interface PairingTokenRecord {
  tokenHash: string;
  customerId: string;
  rigId: string;
  expiresAt: string;
  usedAt: string | null;
  pairedDeviceId: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface RigWithDevices {
  rig: Rig;
  devices: Device[];
  activePairingExpiresAt: string | null;
}

export interface SessionRating {
  stars: 1 | 2 | 3 | 4 | 5;
  comment: string;
  ratedByUserId: string;
  ratedByName: string;
  ratedAt: string;
}

export interface SessionRecord {
  sessionId: string;
  customerId: string;
  companyName: string;
  rigId: string;
  rigName: string;
  location: string;
  deviceId: string;
  deviceLabel: string;
  cameraAngle: string;
  technicianId: string;
  technicianName: string;
  expertId: string | null;
  expertName: string | null;
  issueSummary: string;
  livekitRoomName: string | null;
  status: SessionStatus;
  requestedAt: string;
  acceptedAt: string | null;
  technicianJoinedAt: string | null;
  expertJoinedAt: string | null;
  lastTechnicianHeartbeatAt: string | null;
  lastExpertHeartbeatAt: string | null;
  reconnectingSince: string | null;
  emergencyActivatedAt: string | null;
  emergencyReason: string | null;
  emergencyAuthorizedBy: string | null;
  endedAt: string | null;
  finalizedAt: string | null;
  cancelledAt: string | null;
  failureReason: string | null;
  rating: SessionRating | null;
  totalBillableSeconds: number;
  billableMinutes: number;
  planMinutesUsed: number;
  extraCreditMinutesUsed: number;
  overageMinutes: number;
  overageCostCents: number;
  totalCostCents: number;
  currency: CurrencyCode;
}

export interface UsageInterval {
  intervalId: string;
  sessionId: string;
  customerId: string;
  deviceId: string;
  startTime: string;
  endTime: string | null;
  closedReason: "pause" | "disconnect" | "end" | null;
}

export interface CreditBucket {
  bucketId: string;
  customerId: string;
  deviceId: string;
  source: "plan_monthly" | "plan_rollover" | "extra_credit";
  grantedMinutes: number;
  remainingMinutes: number;
  expiresAt: string | null;
  referenceId: string;
  createdAt: string;
}

export interface CreditLedgerEntry {
  entryId: string;
  customerId: string;
  deviceId: string;
  sessionId: string | null;
  transactionType: "grant" | "consume" | "overage" | "rollover" | "expire" | "adjustment";
  bucketSource: "plan_monthly" | "plan_rollover" | "extra_credit" | "overage";
  minutes: number;
  amountCents: number;
  currency: CurrencyCode;
  timestamp: string;
  referenceId: string;
  note: string;
}

export interface HourTopupRequest {
  requestId: string;
  customerId: string;
  rigId: string;
  rigName: string;
  deviceId: string;
  deviceLabel: string;
  cameraAngle: string;
  requestedHours: number;
  note: string;
  status: "pending" | "approved" | "rejected" | "fulfilled";
  requestedByUserId: string;
  requestedByName: string;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface EmergencyAuditEntry {
  auditId: string;
  customerId: string;
  sessionId: string;
  actorUserId: string;
  actorRole: Role;
  authorized: boolean;
  reason: string;
  previousRateType: RateType;
  newRateType: RateType;
  policyVersion: number;
  timestamp: string;
}

export interface DeviceHoursSummary {
  deviceId: string;
  planMinutesRemaining: number;
  rolloverMinutesRemaining: number;
  extraCreditMinutesRemaining: number;
  totalMinutesRemaining: number;
  pendingOverageMinutes: number;
  planTier: DevicePlanTier | null;
  subscriptionStatus: BillingStatus;
}

export interface BillingSegment {
  segmentId: string;
  sessionId: string;
  customerId: string;
  startTime: string;
  endTime: string | null;
  rateType: RateType;
  ratePerMinuteCents: number;
  durationSeconds: number;
  billableMinutes: number;
  amountCents: number;
  currency: CurrencyCode;
}

/**
 * Configurable demo pricing defaults from RemoteRig_Expert_Developer_Specification.md §3.1.
 * All monetary amounts are stored as integer minor units (cents).
 */
export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  monthlyMinimumCents: number;
  standardRatePerMinuteCents: number;
  emergencyRatePerMinuteCents: number;
  includedStandardMinutes: number;
  currency: CurrencyCode;
  isDemoDefault: true;
}

export const DEMO_PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  starter: {
    tier: "starter",
    name: "Starter — Remote Support",
    monthlyMinimumCents: 29900,
    standardRatePerMinuteCents: 150,
    emergencyRatePerMinuteCents: 300,
    includedStandardMinutes: 0,
    currency: "USD",
    isDemoDefault: true,
  },
  professional: {
    tier: "professional",
    name: "Professional — Operations Support",
    monthlyMinimumCents: 99900,
    standardRatePerMinuteCents: 125,
    emergencyRatePerMinuteCents: 250,
    includedStandardMinutes: 300,
    currency: "USD",
    isDemoDefault: true,
  },
  enterprise: {
    tier: "enterprise",
    name: "Enterprise — Critical Operations",
    monthlyMinimumCents: 249900,
    standardRatePerMinuteCents: 100,
    emergencyRatePerMinuteCents: 200,
    includedStandardMinutes: 1000,
    currency: "USD",
    isDemoDefault: true,
  },
};

export const RegisterAccountInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  companyName: z.string().trim().min(2).max(120),
  country: z.string().trim().min(2).max(80),
});

export const ProvisionTeamUserInputSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(2).max(80),
  role: z.enum(["technician", "rig_supervisor", "remote_expert", "customer_billing_admin"]),
  assignedRigId: z.string().trim().min(3).max(80).optional().nullable(),
});

export const CreateRigInputSchema = z.object({
  rigName: z.string().trim().min(2).max(80),
  location: z.string().trim().min(2).max(120),
});

export const UpdateRigInputSchema = z.object({
  rigName: z.string().trim().min(2).max(80).optional(),
  location: z.string().trim().min(2).max(120).optional(),
  status: z.enum(["unpaired", "inactive"]).optional(),
});

export const PairDeviceInputSchema = z.object({
  pairingCode: z.string().trim().min(10).max(200),
  deviceType: z.enum(["smart_glasses", "mobile_web"]).default("mobile_web"),
  deviceLabel: z.string().trim().min(2).max(80).optional(),
  cameraAngle: z.string().trim().min(2).max(60).optional(),
});

export const CreateSessionInputSchema = z.object({
  rigId: z.string().trim().min(3).max(80),
  deviceId: z.string().trim().min(3).max(80),
  issueSummary: z.string().trim().max(240).optional().default("Remote technical assistance requested"),
});

export interface DevicePlanDefinition {
  tier: DevicePlanTier;
  name: string;
  includedHours: number;
  includedMinutes: number;
  monthlyPriceCents: number;
  standardRatePerMinuteCents: number;
  emergencyRatePerMinuteCents: number;
  currency: CurrencyCode;
}

export const DEVICE_PLAN_CATALOG: Record<DevicePlanTier, DevicePlanDefinition> = {
  pack_10h: {
    tier: "pack_10h",
    name: "10 Hours / Month",
    includedHours: 10,
    includedMinutes: 600,
    monthlyPriceCents: 69900,
    standardRatePerMinuteCents: 125,
    emergencyRatePerMinuteCents: 250,
    currency: "USD",
  },
  pack_25h: {
    tier: "pack_25h",
    name: "25 Hours / Month",
    includedHours: 25,
    includedMinutes: 1500,
    monthlyPriceCents: 164900,
    standardRatePerMinuteCents: 125,
    emergencyRatePerMinuteCents: 250,
    currency: "USD",
  },
  pack_50h: {
    tier: "pack_50h",
    name: "50 Hours / Month",
    includedHours: 50,
    includedMinutes: 3000,
    monthlyPriceCents: 299900,
    standardRatePerMinuteCents: 125,
    emergencyRatePerMinuteCents: 250,
    currency: "USD",
  },
};

export interface CreditPackDefinition {
  tier: CreditPackTier;
  name: string;
  hours: number;
  minutes: number;
  priceCents: number;
  currency: CurrencyCode;
}

export const CREDIT_PACK_CATALOG: Record<CreditPackTier, CreditPackDefinition> = {
  credit_3h: {
    tier: "credit_3h",
    name: "3 Hours Credit Pack",
    hours: 3,
    minutes: 180,
    priceCents: 22500,
    currency: "USD",
  },
  credit_10h: {
    tier: "credit_10h",
    name: "10 Hours Credit Pack",
    hours: 10,
    minutes: 600,
    priceCents: 70000,
    currency: "USD",
  },
  credit_15h: {
    tier: "credit_15h",
    name: "15 Hours Credit Pack",
    hours: 15,
    minutes: 900,
    priceCents: 97500,
    currency: "USD",
  },
};

export const CreateHourTopupRequestSchema = z.object({
  rigId: z.string().trim().min(3),
  deviceId: z.string().trim().min(3),
  requestedHours: z.number().int().min(1).max(500),
  note: z.string().trim().max(240).optional().default(""),
});

export const FlagEmergencyInputSchema = z.object({
  reason: z.string().trim().min(3).max(240),
});

export const RateSessionInputSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(240).optional().default(""),
});

export interface CountryTaxRule {
  countryCode: string;
  countryName: string;
  taxLabel: string;
  percentage: number;
}

export const COUNTRY_TAX_CATALOG: readonly CountryTaxRule[] = [
  { countryCode: "US", countryName: "United States", taxLabel: "US Sales Tax", percentage: 8.25 },
  { countryCode: "GB", countryName: "United Kingdom", taxLabel: "UK VAT", percentage: 20.0 },
  { countryCode: "IN", countryName: "India", taxLabel: "India GST", percentage: 18.0 },
  { countryCode: "SG", countryName: "Singapore", taxLabel: "Singapore GST", percentage: 9.0 },
  { countryCode: "AU", countryName: "Australia", taxLabel: "Australia GST", percentage: 10.0 },
  { countryCode: "CA", countryName: "Canada", taxLabel: "Canada HST", percentage: 13.0 },
  { countryCode: "NO", countryName: "Norway", taxLabel: "Norway MVA", percentage: 25.0 },
  { countryCode: "AE", countryName: "United Arab Emirates", taxLabel: "UAE VAT", percentage: 5.0 },
  { countryCode: "NG", countryName: "Nigeria", taxLabel: "Nigeria VAT", percentage: 7.5 },
  { countryCode: "BR", countryName: "Brazil", taxLabel: "Brazil ISS", percentage: 12.0 },
];

export function resolveCountryTaxRule(countryInput: string): CountryTaxRule {
  const normalized = countryInput.trim().toUpperCase();
  const byCode = COUNTRY_TAX_CATALOG.find((c) => c.countryCode === normalized);
  if (byCode) return byCode;
  const byName = COUNTRY_TAX_CATALOG.find(
    (c) => c.countryName.toUpperCase() === normalized
  );
  if (byName) return byName;
  return {
    countryCode: normalized.length === 2 ? normalized : "US",
    countryName: countryInput.trim() || "United States",
    taxLabel: "Standard Tax",
    percentage: 10.0,
  };
}

export function getCrossBorderTaxTreatment(countryInput: string): {
  supplierCountry: string;
  customerCountryCode: string;
  customerCountryName: string;
  taxLabel: string;
  percentage: number;
  treatmentNote: string;
} {
  const rule = resolveCountryTaxRule(countryInput);
  const isIndiaDomestic = rule.countryCode === "IN";
  return {
    supplierCountry: "India",
    customerCountryCode: rule.countryCode,
    customerCountryName: rule.countryName,
    taxLabel: rule.taxLabel,
    percentage: rule.percentage,
    treatmentNote: isIndiaDomestic
      ? "Domestic B2B engineering supply (India GST + GSTIN)"
      : `Cross-border B2B export from India to ${rule.countryName} (${rule.taxLabel} ${rule.percentage}% · Tax ID supported)`,
  };
}

export const BillingAddressInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  line1: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().max(100).optional().default(""),
  postalCode: z.string().trim().min(2).max(30),
  country: z.string().trim().length(2),
});

export const CreatePlanCheckoutInputSchema = z.object({
  deviceId: z.string().trim().min(3),
  planTier: z.enum(["pack_10h", "pack_25h", "pack_50h"]),
  billingAddress: BillingAddressInputSchema.optional(),
});

export const CreateCreditsCheckoutInputSchema = z.object({
  deviceId: z.string().trim().min(3),
  topupRequestId: z.string().trim().min(3).optional(),
  items: z
    .array(
      z.object({
        tier: z.enum(["credit_3h", "credit_10h", "credit_15h"]),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(10),
  billingAddress: BillingAddressInputSchema.optional(),
});
