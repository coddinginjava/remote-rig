"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, Pause, Play } from "lucide-react";
import { type Role } from "@/lib/domain/contracts";

interface CostApiPayload {
  session: {
    sessionId: string;
    status: string;
    emergencyActivatedAt: string | null;
    emergencyAuthorizedBy: string | null;
    emergencyReason: string | null;
    planMinutesUsed: number;
    extraCreditMinutesUsed: number;
    overageMinutes: number;
  };
  pricing: {
    calculationStatus: "estimate" | "finalized";
    currency: string;
    totalRawSeconds: number;
    totalBillableMinutes: number;
    totalCreditMinutesRequired: number;
    totalAmountCents: number;
    currentRateType: "standard" | "emergency";
    currentRatePerMinuteCents: number;
    explanation: string;
  };
  deviceWallet: {
    planMinutesRemaining: number;
    extraCreditMinutesRemaining: number;
    totalMinutesRemaining: number;
  };
  projectedOverageMinutes: number;
  isOveraging: boolean;
}

function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

function formatMMSS(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatMinutesAsHours(minutes: number): string {
  return `${(minutes / 60).toFixed(2)} hrs (${minutes}m)`;
}

export function SessionLiveBillingBar({
  sessionId,
  role,
  compact = false,
  canFlagEmergency = true,
}: {
  sessionId: string;
  role: Role;
  compact?: boolean;
  canFlagEmergency?: boolean;
}) {
  const [data, setData] = useState<CostApiPayload | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState("Critical offshore fault escalation");
  const [showEmergencyInput, setShowEmergencyInput] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchCost = useCallback(async () => {
    try {
      const res = await fetch(`/api/sessions/${sessionId}/cost`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.ok && json.data) {
        const payload = json.data as CostApiPayload;
        setData(payload);
        // Resynchronize local display ticker with authoritative server seconds
        setDisplaySeconds(payload.pricing.totalRawSeconds);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [sessionId]);

  useEffect(() => {
    fetchCost();
    const pollId = window.setInterval(fetchCost, 2500);
    return () => window.clearInterval(pollId);
  }, [fetchCost]);

  useEffect(() => {
    if (data?.session.status !== "Active") return;
    const tickId = window.setInterval(() => {
      setDisplaySeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [data?.session.status]);

  async function handlePauseToggle() {
    if (!data) return;
    setActionError(null);
    setBusyAction(true);
    try {
      const nextAction = data.session.status === "Paused" ? "resume" : "pause";
      const res = await fetch(`/api/sessions/${sessionId}/pause`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: nextAction }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to update pause state.");
      }
      await fetchCost();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTriggerEmergency() {
    setActionError(null);
    setBusyAction(true);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/emergency`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: emergencyReason.trim() || "Emergency escalation" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Emergency activation rejected.");
      }
      setShowEmergencyInput(false);
      await fetchCost();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to flag emergency.");
    } finally {
      setBusyAction(false);
    }
  }

  if (!data) {
    return (
      <div className="surface-panel p-3 font-mono-tech text-xs text-[var(--ink-secondary)]">
        Syncing authoritative server clock...
      </div>
    );
  }

  const isEmergency = data.pricing.currentRateType === "emergency";
  const isActiveOrPaused =
    data.session.status === "Active" || data.session.status === "Paused";

  return (
    <div className="surface-panel p-3.5 sm:p-4 space-y-3">
      {/* Top Status & Rate Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              data.session.status === "Active"
                ? isEmergency
                  ? "bg-[var(--accent-red)]"
                  : "bg-[var(--ink-primary)]"
                : "bg-[var(--ink-secondary)]"
            }`}
          />
          <span className="font-mono-tech text-xs uppercase font-medium">
            {data.session.status === "Connecting"
              ? "AWAITING DUAL-PARTY CONNECTION"
              : data.session.status}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border ${
              isEmergency
                ? "border-[var(--accent-red)] bg-[var(--accent-red)] text-white"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]"
            }`}
          >
            {isEmergency ? "EMERGENCY 2X" : "STANDARD"} ·{" "}
            {formatCents(
              data.pricing.currentRatePerMinuteCents,
              data.pricing.currency
            )}
            /min
          </span>

          {data.isOveraging && (
            <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--accent-red)] text-[var(--accent-red)]">
              OVERAGE ACCRUING ({data.projectedOverageMinutes}m)
            </span>
          )}
        </div>
      </div>

      {/* Authoritative Metrics Grid */}
      <div
        className={`grid ${
          compact ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"
        } gap-3 hairline-t pt-3 font-mono-tech`}
      >
        <div>
          <div className="text-[10px] uppercase text-[var(--ink-secondary)]">
            Billable Clock
          </div>
          <div className="text-lg sm:text-2xl tabular-nums mt-0.5">
            {formatMMSS(displaySeconds)}
          </div>
        </div>

        <div>
          <div className="text-[10px] uppercase text-[var(--ink-secondary)]">
            {data.pricing.calculationStatus === "finalized"
              ? "Final Charge"
              : "Est. Cost (Live)"}
          </div>
          <div className="text-lg sm:text-2xl tabular-nums mt-0.5">
            {formatCents(data.pricing.totalAmountCents, data.pricing.currency)}
          </div>
        </div>

        {!compact && (
          <div>
            <div className="text-[10px] uppercase text-[var(--ink-secondary)]">
              Credit Deduction
            </div>
            <div className="text-sm sm:text-base tabular-nums mt-1">
              {data.pricing.totalCreditMinutesRequired} min eq.
            </div>
          </div>
        )}

        <div>
          <div className="text-[10px] uppercase text-[var(--ink-secondary)]">
            {role === "technician" ? "Total Hours Left" : "Device Hours Left"}
          </div>
          <div className="text-xs sm:text-sm tabular-nums mt-1">
            {role === "technician" ? (
              formatMinutesAsHours(data.deviceWallet.totalMinutesRemaining)
            ) : (
              <span>
                {(data.deviceWallet.totalMinutesRemaining / 60).toFixed(2)}h
                <span className="block text-[10px] text-[var(--ink-secondary)]">
                  Plan {(data.deviceWallet.planMinutesRemaining / 60).toFixed(1)}h
                  · Extra{" "}
                  {(data.deviceWallet.extraCreditMinutesRemaining / 60).toFixed(
                    1
                  )}
                  h
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="p-2 rounded-[2px] border border-[var(--accent-red)] text-[11px] font-mono-tech text-[var(--accent-red)]"
        >
          {actionError}
        </div>
      )}

      {/* Session Pause / Resume & Emergency Flag Controls */}
      {isActiveOrPaused && (
        <div className="hairline-t pt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {(role === "remote_expert" ||
              role === "platform_admin" ||
              role === "rig_supervisor" ||
              role === "customer_billing_admin") && (
              <button
                type="button"
                disabled={busyAction}
                onClick={handlePauseToggle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-hairline)] text-[11px] font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
              >
                {data.session.status === "Paused" ? (
                  <>
                    <Play className="h-3 w-3" strokeWidth={1.5} />
                    <span>Resume Clock</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3" strokeWidth={1.5} />
                    <span>Pause Clock</span>
                  </>
                )}
              </button>
            )}

            {canFlagEmergency && !data.session.emergencyActivatedAt && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setShowEmergencyInput((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--accent-red)] text-[11px] font-mono-tech uppercase text-[var(--accent-red)] hover:bg-[var(--accent-red)] hover:text-white transition-colors cursor-pointer"
              >
                <AlertOctagon className="h-3 w-3" strokeWidth={1.5} />
                <span>Flag Emergency (2x)</span>
              </button>
            )}
          </div>

          {data.session.emergencyActivatedAt && (
            <span className="font-mono-tech text-[10px] uppercase text-[var(--accent-red)]">
              EMERGENCY FLAGGED BY {data.session.emergencyAuthorizedBy}
            </span>
          )}
        </div>
      )}

      {showEmergencyInput && (
        <div className="hairline-t pt-2.5 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={emergencyReason}
            onChange={(e) => setEmergencyReason(e.target.value)}
            placeholder="Reason for emergency escalation..."
            className="flex-1 h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
          />
          <button
            type="button"
            disabled={busyAction}
            onClick={handleTriggerEmergency}
            className="px-4 h-9 rounded-full bg-[var(--accent-red)] text-white text-xs font-mono-tech uppercase font-medium cursor-pointer"
          >
            Confirm 2x Rate
          </button>
        </div>
      )}
    </div>
  );
}
