import {
  DEVICE_PLAN_CATALOG,
  getCrossBorderTaxTreatment,
  type BillingSegment,
  type CurrencyCode,
  type Device,
  type DeviceHoursSummary,
  type Rig,
  type SessionRecord,
} from "@/lib/domain/contracts";

export interface SessionInvoiceLineItem {
  sessionId: string;
  rigName: string;
  cameraAngle: string;
  technicianName: string;
  expertName: string | null;
  startedAt: string;
  rateWindow: "Standard" | "Emergency" | "Mixed";
  standardMinutes: number;
  emergencyMinutes: number;
  planOffsetMinutes: number;
  creditOffsetMinutes: number;
  overageMinutes: number;
  netChargeCents: number;
}

export interface InvoiceBreakupSummary {
  isUpcomingPreview: boolean;
  periodStartIso: string;
  periodEndIso: string;
  currency: CurrencyCode;
  activeDeviceSubscriptions: Array<{
    deviceId: string;
    label: string;
    planName: string;
    monthlyPriceCents: number;
  }>;
  baseSubscriptionSubtotalCents: number;
  standardMinutesTotal: number;
  standardGrossValueCents: number;
  emergencyMinutesTotal: number;
  emergencyGrossValueCents: number;
  includedPlanMinutesApplied: number;
  prepaidCreditMinutesApplied: number;
  overageMinutesTotal: number;
  overageChargesCents: number;
  subtotalBeforeTaxCents: number;
  taxCents: number;
  totalPayableCents: number;
  crossBorderTax: ReturnType<typeof getCrossBorderTaxTreatment> & {
    taxIdValue: string | null;
  };
  sessionLines: SessionInvoiceLineItem[];
}

export function buildInvoiceBreakup(params: {
  isUpcomingPreview: boolean;
  periodStartIso: string;
  periodEndIso: string;
  currency: CurrencyCode;
  customerCountry: string;
  taxIdValue?: string | null;
  stripeBaseSubtotalCents?: number | null;
  stripeTaxCents?: number | null;
  stripeTotalCents?: number | null;
  devices: Array<{ device: Device; rig: Rig | null; summary: DeviceHoursSummary }>;
  sessions: SessionRecord[];
  segments: BillingSegment[];
}): InvoiceBreakupSummary {
  const startMs = Date.parse(params.periodStartIso);
  const endMs = Date.parse(params.periodEndIso);

  const segsBySession = new Map<string, BillingSegment[]>();
  for (const seg of params.segments) {
    const arr = segsBySession.get(seg.sessionId) ?? [];
    arr.push(seg);
    segsBySession.set(seg.sessionId, arr);
  }

  const periodSessions = params.sessions.filter((s) => {
    if (
      s.status !== "Ended" &&
      s.status !== "Finalized" &&
      s.status !== "Invoiced"
    ) {
      return false;
    }
    const ts = Date.parse(s.finalizedAt ?? s.endedAt ?? s.requestedAt);
    return ts >= startMs && ts <= endMs;
  });

  const activeDeviceSubscriptions = params.devices
    .filter((d) => Boolean(d.summary.planTier))
    .map((d) => {
      const plan = DEVICE_PLAN_CATALOG[d.summary.planTier!];
      return {
        deviceId: d.device.deviceId,
        label: `${d.rig?.rigName ?? d.device.rigId} · ${d.device.cameraAngle}`,
        planName: plan.name,
        monthlyPriceCents: plan.monthlyPriceCents,
      };
    });

  const computedBaseSubtotal = activeDeviceSubscriptions.reduce(
    (sum, s) => sum + s.monthlyPriceCents,
    0
  );

  let standardMinutesTotal = 0;
  let standardGrossValueCents = 0;
  let emergencyMinutesTotal = 0;
  let emergencyGrossValueCents = 0;
  let includedPlanMinutesApplied = 0;
  let prepaidCreditMinutesApplied = 0;
  let overageMinutesTotal = 0;
  let overageChargesCents = 0;

  const sessionLines: SessionInvoiceLineItem[] = periodSessions.map((sess) => {
    const segs = segsBySession.get(sess.sessionId) ?? [];
    const stdMins =
      segs.length > 0
        ? segs
            .filter((g) => g.rateType === "standard")
            .reduce((a, g) => a + g.billableMinutes, 0)
        : sess.billableMinutes;
    const emgMins =
      segs.length > 0
        ? segs
            .filter((g) => g.rateType === "emergency")
            .reduce((a, g) => a + g.billableMinutes, 0)
        : 0;
    const stdCents =
      segs.length > 0
        ? segs
            .filter((g) => g.rateType === "standard")
            .reduce((a, g) => a + g.amountCents, 0)
        : stdMins * DEVICE_PLAN_CATALOG.pack_10h.standardRatePerMinuteCents;
    const emgCents =
      segs.length > 0
        ? segs
            .filter((g) => g.rateType === "emergency")
            .reduce((a, g) => a + g.amountCents, 0)
        : 0;

    const rateWindow: SessionInvoiceLineItem["rateWindow"] =
      stdMins > 0 && emgMins > 0
        ? "Mixed"
        : emgMins > 0
          ? "Emergency"
          : "Standard";

    standardMinutesTotal += stdMins;
    standardGrossValueCents += stdCents;
    emergencyMinutesTotal += emgMins;
    emergencyGrossValueCents += emgCents;
    includedPlanMinutesApplied += sess.planMinutesUsed;
    prepaidCreditMinutesApplied += sess.extraCreditMinutesUsed;
    overageMinutesTotal += sess.overageMinutes;
    overageChargesCents += sess.overageCostCents;

    return {
      sessionId: sess.sessionId,
      rigName: sess.rigName,
      cameraAngle: sess.cameraAngle,
      technicianName: sess.technicianName,
      expertName: sess.expertName,
      startedAt: sess.acceptedAt ?? sess.requestedAt,
      rateWindow,
      standardMinutes: stdMins,
      emergencyMinutes: emgMins,
      planOffsetMinutes: sess.planMinutesUsed,
      creditOffsetMinutes: sess.extraCreditMinutesUsed,
      overageMinutes: sess.overageMinutes,
      netChargeCents: sess.overageCostCents,
    };
  });

  const taxMeta = getCrossBorderTaxTreatment(params.customerCountry);
  const baseSubscriptionSubtotalCents =
    typeof params.stripeBaseSubtotalCents === "number"
      ? Math.max(0, params.stripeBaseSubtotalCents - overageChargesCents)
      : computedBaseSubtotal;

  const subtotalBeforeTaxCents =
    typeof params.stripeBaseSubtotalCents === "number"
      ? params.stripeBaseSubtotalCents
      : baseSubscriptionSubtotalCents + overageChargesCents;

  const taxCents =
    typeof params.stripeTaxCents === "number"
      ? params.stripeTaxCents
      : Math.round((subtotalBeforeTaxCents * taxMeta.percentage) / 100);

  const totalPayableCents =
    typeof params.stripeTotalCents === "number"
      ? params.stripeTotalCents
      : subtotalBeforeTaxCents + taxCents;

  return {
    isUpcomingPreview: params.isUpcomingPreview,
    periodStartIso: params.periodStartIso,
    periodEndIso: params.periodEndIso,
    currency: params.currency,
    activeDeviceSubscriptions,
    baseSubscriptionSubtotalCents,
    standardMinutesTotal,
    standardGrossValueCents,
    emergencyMinutesTotal,
    emergencyGrossValueCents,
    includedPlanMinutesApplied,
    prepaidCreditMinutesApplied,
    overageMinutesTotal,
    overageChargesCents,
    subtotalBeforeTaxCents,
    taxCents,
    totalPayableCents,
    crossBorderTax: {
      ...taxMeta,
      taxIdValue: params.taxIdValue ?? null,
    },
    sessionLines,
  };
}
