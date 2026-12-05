import { type SessionStatus } from "@/lib/domain/contracts";

/**
 * Authoritative session state transition table per Spec §7.2:
 * Requested -> Accepted -> Connecting -> Active <-> Paused/Reconnecting -> Ended -> Finalized -> Invoiced
 * with explicit Cancelled / Failed termination paths.
 */
export const SESSION_TRANSITIONS: Record<SessionStatus, readonly SessionStatus[]> = {
  Requested: ["Accepted", "Cancelled"],
  Accepted: ["Connecting", "Cancelled", "Failed"],
  Connecting: ["Active", "Failed", "Ended"],
  Active: ["Paused", "Reconnecting", "Ended", "Failed"],
  Paused: ["Active", "Ended", "Failed"],
  Reconnecting: ["Active", "Ended", "Failed"],
  Ended: ["Finalized"],
  Finalized: ["Invoiced"],
  Invoiced: [],
  Cancelled: [],
  Failed: [],
};

export function canTransitionSession(
  from: SessionStatus,
  to: SessionStatus
): boolean {
  return SESSION_TRANSITIONS[from].includes(to);
}

export function assertSessionTransition(
  from: SessionStatus,
  to: SessionStatus
): void {
  if (!canTransitionSession(from, to)) {
    throw new Error(`Invalid session state transition: ${from} -> ${to}`);
  }
}

export function isBillableState(status: SessionStatus): boolean {
  return status === "Active";
}
