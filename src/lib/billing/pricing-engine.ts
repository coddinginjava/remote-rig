import { type CurrencyCode, type RateType } from "@/lib/domain/contracts";

export interface PricingIntervalInput {
  startTimeIso: string;
  endTimeIso: string;
}

export interface PricingConfigInput {
  afterHoursUtcStart: string; // e.g. "18:00"
  afterHoursUtcEnd: string; // e.g. "05:59"
  standardRatePerMinuteCents: number; // e.g. 125 ($1.25/min)
  emergencyRatePerMinuteCents: number; // e.g. 250 ($2.50/min)
  currency: CurrencyCode;
}

export interface PricedSegmentBreakdown {
  startTime: string;
  endTime: string;
  rateType: RateType;
  ratePerMinuteCents: number;
  durationSeconds: number;
  billableMinutes: number;
  creditMinutesRequired: number;
  amountCents: number;
}

export interface SessionPricingResult {
  calculationStatus: "estimate" | "finalized";
  currency: CurrencyCode;
  totalRawSeconds: number;
  standardRawSeconds: number;
  emergencyRawSeconds: number;
  standardBillableMinutes: number;
  emergencyBillableMinutes: number;
  totalBillableMinutes: number;
  /** Standard deducts 1 credit-minute/min; Emergency deducts 2 credit-minutes/min per confirmed policy. */
  totalCreditMinutesRequired: number;
  standardAmountCents: number;
  emergencyAmountCents: number;
  totalAmountCents: number;
  currentRateType: RateType;
  currentRatePerMinuteCents: number;
  segments: PricedSegmentBreakdown[];
  explanation: string;
}

function parseUtcHHMM(hhmm: string): { hour: number; minute: number } {
  const [hStr, mStr] = hhmm.split(":");
  return {
    hour: Number(hStr ?? 0),
    minute: Number(mStr ?? 0),
  };
}

function minutesSinceMidnightUtc(ms: number): number {
  const d = new Date(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function isUtcAfterHoursMs(
  ms: number,
  afterHoursUtcStart: string,
  afterHoursUtcEnd: string
): boolean {
  const start = parseUtcHHMM(afterHoursUtcStart);
  const end = parseUtcHHMM(afterHoursUtcEnd);
  const startMin = start.hour * 60 + start.minute;
  const endMin = end.hour * 60 + end.minute;
  const currentMin = minutesSinceMidnightUtc(ms);

  if (startMin <= endMin) {
    return currentMin >= startMin && currentMin <= endMin;
  }
  // Wraps across midnight UTC (e.g., 18:00 -> 05:59)
  return currentMin >= startMin || currentMin <= endMin;
}

function nextUtcBoundaryMs(
  currentMs: number,
  afterHoursUtcStart: string,
  afterHoursUtcEnd: string
): number {
  const d = new Date(currentMs);
  const start = parseUtcHHMM(afterHoursUtcStart);
  const end = parseUtcHHMM(afterHoursUtcEnd);

  // End boundary is inclusive through HH:59:59.999, so rate flips at (end + 1 minute)
  const endFlipTotalMin = (end.hour * 60 + end.minute + 1) % 1440;
  const startTotalMin = start.hour * 60 + start.minute;

  const candidates: number[] = [];
  for (const dayOffset of [0, 1]) {
    const baseUtc = Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate() + dayOffset,
      0,
      0,
      0,
      0
    );
    candidates.push(baseUtc + startTotalMin * 60_000);
    candidates.push(baseUtc + endFlipTotalMin * 60_000);
  }

  const future = candidates.filter((t) => t > currentMs).sort((a, b) => a - b);
  return future[0] ?? currentMs + 86_400_000;
}

/**
 * Pure, deterministic pricing calculation:
 * - Splits active intervals at exact UTC after-hours transitions and manual emergency timestamp.
 * - Aggregates raw seconds per rateType (standard vs emergency) and rounds UP once per rate group
 *   (no per-tick or double rounding), enforcing a minimum of 1 billable minute when totalSeconds > 0.
 * - All monetary amounts are integer minor units (cents).
 */
export function calculateSessionPricing(params: {
  intervals: PricingIntervalInput[];
  config: PricingConfigInput;
  manualEmergencyActivatedAtIso: string | null;
  referenceNowIso: string;
  isFinalized: boolean;
}): SessionPricingResult {
  const { config, manualEmergencyActivatedAtIso, referenceNowIso, isFinalized } = params;
  const manualEmergencyMs = manualEmergencyActivatedAtIso
    ? Date.parse(manualEmergencyActivatedAtIso)
    : null;
  const nowMs = Date.parse(referenceNowIso);

  const subSlices: Array<{
    startMs: number;
    endMs: number;
    rateType: RateType;
  }> = [];

  for (const interval of params.intervals) {
    let cursor = Date.parse(interval.startTimeIso);
    const intervalEnd = Date.parse(interval.endTimeIso);
    if (!Number.isFinite(cursor) || !Number.isFinite(intervalEnd) || intervalEnd <= cursor) {
      continue;
    }

    while (cursor < intervalEnd) {
      const utcNext = nextUtcBoundaryMs(
        cursor,
        config.afterHoursUtcStart,
        config.afterHoursUtcEnd
      );
      let sliceEnd = Math.min(intervalEnd, utcNext);
      if (manualEmergencyMs !== null && manualEmergencyMs > cursor && manualEmergencyMs < sliceEnd) {
        sliceEnd = manualEmergencyMs;
      }

      const isManualEmergency = manualEmergencyMs !== null && cursor >= manualEmergencyMs;
      const isAfterHours = isUtcAfterHoursMs(
        cursor,
        config.afterHoursUtcStart,
        config.afterHoursUtcEnd
      );

      subSlices.push({
        startMs: cursor,
        endMs: sliceEnd,
        rateType: isManualEmergency || isAfterHours ? "emergency" : "standard",
      });
      cursor = sliceEnd;
    }
  }

  let standardRawSeconds = 0;
  let emergencyRawSeconds = 0;

  for (const s of subSlices) {
    const secs = Math.max(0, Math.floor((s.endMs - s.startMs) / 1000));
    if (s.rateType === "emergency") {
      emergencyRawSeconds += secs;
    } else {
      standardRawSeconds += secs;
    }
  }

  const totalRawSeconds = standardRawSeconds + emergencyRawSeconds;

  // Single-pass ceiling rounding per rate category at session boundary (no double rounding)
  const standardBillableMinutes =
    standardRawSeconds > 0 ? Math.ceil(standardRawSeconds / 60) : 0;
  const emergencyBillableMinutes =
    emergencyRawSeconds > 0 ? Math.ceil(emergencyRawSeconds / 60) : 0;
  const totalBillableMinutes = standardBillableMinutes + emergencyBillableMinutes;

  const standardAmountCents =
    standardBillableMinutes * config.standardRatePerMinuteCents;
  const emergencyAmountCents =
    emergencyBillableMinutes * config.emergencyRatePerMinuteCents;
  const totalAmountCents = standardAmountCents + emergencyAmountCents;

  // Emergency consumes 2x device hours/minutes per confirmed policy
  const totalCreditMinutesRequired =
    standardBillableMinutes + emergencyBillableMinutes * 2;

  const currentIsManualEmergency =
    manualEmergencyMs !== null && nowMs >= manualEmergencyMs;
  const currentIsAfterHours = isUtcAfterHoursMs(
    nowMs,
    config.afterHoursUtcStart,
    config.afterHoursUtcEnd
  );
  const currentRateType: RateType =
    currentIsManualEmergency || currentIsAfterHours ? "emergency" : "standard";
  const currentRatePerMinuteCents =
    currentRateType === "emergency"
      ? config.emergencyRatePerMinuteCents
      : config.standardRatePerMinuteCents;

  const segments: PricedSegmentBreakdown[] = subSlices.map((s) => {
    const secs = Math.max(0, Math.floor((s.endMs - s.startMs) / 1000));
    const ratePerMin =
      s.rateType === "emergency"
        ? config.emergencyRatePerMinuteCents
        : config.standardRatePerMinuteCents;
    const mins = secs > 0 ? Math.ceil(secs / 60) : 0;
    return {
      startTime: new Date(s.startMs).toISOString(),
      endTime: new Date(s.endMs).toISOString(),
      rateType: s.rateType,
      ratePerMinuteCents: ratePerMin,
      durationSeconds: secs,
      billableMinutes: mins,
      creditMinutesRequired: s.rateType === "emergency" ? mins * 2 : mins,
      amountCents: mins * ratePerMin,
    };
  });

  const explanation =
    totalRawSeconds === 0
      ? "Billable clock starts only after both technician and expert connect."
      : `Single-pass ceiling rounding: ${standardRawSeconds}s std -> ${standardBillableMinutes}m, ${emergencyRawSeconds}s emg -> ${emergencyBillableMinutes}m (2x credit deduction = ${totalCreditMinutesRequired} credit-min).`;

  return {
    calculationStatus: isFinalized ? "finalized" : "estimate",
    currency: config.currency,
    totalRawSeconds,
    standardRawSeconds,
    emergencyRawSeconds,
    standardBillableMinutes,
    emergencyBillableMinutes,
    totalBillableMinutes,
    totalCreditMinutesRequired,
    standardAmountCents,
    emergencyAmountCents,
    totalAmountCents,
    currentRateType,
    currentRatePerMinuteCents,
    segments,
    explanation,
  };
}
