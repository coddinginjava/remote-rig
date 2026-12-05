"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Radio, RefreshCw, Star, Video, X } from "lucide-react";
import {
  type RigWithDevices,
  type Role,
  type SessionRecord,
} from "@/lib/domain/contracts";
import { CompanyLogo } from "@/components/company-logo";
import { LiveKitRoomPanel } from "@/components/livekit-room-panel";
import { SessionLiveBillingBar } from "@/components/session-live-billing-bar";

interface SessionsConsoleProps {
  initialSessions: SessionRecord[];
  role: Role;
  userId: string;
  tenantRigs: RigWithDevices[];
}

export function SessionsConsole({
  initialSessions,
  role,
  userId,
  tenantRigs,
}: SessionsConsoleProps) {
  const [sessions, setSessions] = useState<SessionRecord[]>(initialSessions);
  const [activeRoomSessionId, setActiveRoomSessionId] = useState<string | null>(
    () => {
      const open = initialSessions.find(
        (s) =>
          (s.status === "Accepted" ||
            s.status === "Connecting" ||
            s.status === "Active" ||
            s.status === "Paused" ||
            s.status === "Reconnecting") &&
          (role !== "remote_expert" || s.expertId === userId)
      );
      return open?.sessionId ?? null;
    }
  );
  const [rigsState, setRigsState] = useState<RigWithDevices[]>(tenantRigs);
  const [selectedRigId, setSelectedRigId] = useState<string>(
    tenantRigs.find((r) => r.devices.length > 0)?.rig.rigId ?? ""
  );
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    tenantRigs.find((r) => r.devices.length > 0)?.devices[0]?.deviceId ?? ""
  );
  const [issueSummary, setIssueSummary] = useState(
    "Hydraulic pressure fluctuation on BOP manifold"
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [showLauncher, setShowLauncher] = useState(false);
  const [techFilter, setTechFilter] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);

  const isExpert = role === "remote_expert" || role === "platform_admin";
  const isSupervisorOrAdmin =
    role === "rig_supervisor" ||
    role === "customer_billing_admin" ||
    role === "platform_admin";
  const canRequestFromConsole =
    role === "technician" ||
    role === "rig_supervisor" ||
    role === "customer_billing_admin" ||
    role === "platform_admin";

  const refreshSessions = useCallback(async () => {
    try {
      const [sessRes, rigsRes] = await Promise.all([
        fetch("/api/sessions", { cache: "no-store" }),
        canRequestFromConsole
          ? fetch("/api/rigs", { cache: "no-store" })
          : Promise.resolve(null),
      ]);
      const sessJson = await sessRes.json();
      if (sessRes.ok && sessJson.ok) {
        setSessions(sessJson.data.sessions as SessionRecord[]);
      }
      if (rigsRes) {
        const rigsJson = await rigsRes.json();
        if (rigsRes.ok && rigsJson.ok && Array.isArray(rigsJson.data?.rigs)) {
          setRigsState(rigsJson.data.rigs as RigWithDevices[]);
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [canRequestFromConsole]);

  useEffect(() => {
    const id = window.setInterval(refreshSessions, 2500);
    return () => window.clearInterval(id);
  }, [refreshSessions]);

  // Keep selected rig/device synced when Billing Admin adds/revokes devices
  useEffect(() => {
    const rigsWithDevices = rigsState.filter((r) => r.devices.length > 0);
    if (rigsWithDevices.length === 0) {
      setSelectedRigId("");
      setSelectedDeviceId("");
      setShowLauncher(false);
      return;
    }
    const matchingRig = rigsWithDevices.find((r) => r.rig.rigId === selectedRigId);
    if (!matchingRig) {
      setSelectedRigId(rigsWithDevices[0]!.rig.rigId);
      setSelectedDeviceId(rigsWithDevices[0]!.devices[0]?.deviceId ?? "");
      return;
    }
    if (!matchingRig.devices.some((d) => d.deviceId === selectedDeviceId)) {
      setSelectedDeviceId(matchingRig.devices[0]?.deviceId ?? "");
    }
  }, [rigsState, selectedRigId, selectedDeviceId]);

  const selectedRigObj = rigsState.find((r) => r.rig.rigId === selectedRigId);
  const availableDevices = selectedRigObj?.devices ?? [];

  async function handleRequestSession() {
    if (!selectedRigId || !selectedDeviceId) return;
    setError(null);
    setRequesting(true);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rigId: selectedRigId,
          deviceId: selectedDeviceId,
          issueSummary: issueSummary.trim() || "Remote assistance requested",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        await refreshSessions();
        throw new Error(json?.error?.message ?? "Failed to request session.");
      }
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create request.");
    } finally {
      setRequesting(false);
    }
  }

  async function handleAcceptSession(sessionId: string) {
    setError(null);
    setBusyId(sessionId);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/join`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to accept session.");
      }
      setActiveRoomSessionId(sessionId);
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accept failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelSession(sessionId: string) {
    setError(null);
    setBusyId(sessionId);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from console" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to cancel session.");
      }
      if (activeRoomSessionId === sessionId) {
        setActiveRoomSessionId(null);
      }
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancel failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleEndSession(sessionId: string) {
    setError(null);
    setBusyId(sessionId);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/end`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to end session.");
      }
      setActiveRoomSessionId(null);
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to end session.");
    } finally {
      setBusyId(null);
    }
  }

  const activeRoomSession = sessions.find(
    (s) => s.sessionId === activeRoomSessionId
  );

  const requestedSessions = sessions.filter((s) => s.status === "Requested");
  const activeSessions = sessions.filter(
    (s) =>
      s.status === "Accepted" ||
      s.status === "Connecting" ||
      s.status === "Active" ||
      s.status === "Paused" ||
      s.status === "Reconnecting"
  );
  const closedSessions = sessions.filter(
    (s) =>
      s.status === "Ended" ||
      s.status === "Finalized" ||
      s.status === "Invoiced" ||
      s.status === "Cancelled" ||
      s.status === "Failed"
  );

  const uniqueTechnicians = Array.from(
    new Map(
      sessions.map((s) => [s.technicianId, s.technicianName])
    ).entries()
  );

  const supervisedSessions =
    techFilter === "all"
      ? sessions
      : sessions.filter((s) => s.technicianId === techFilter);

  const completedWorksCount = supervisedSessions.filter(
    (s) =>
      s.status === "Ended" ||
      s.status === "Finalized" ||
      s.status === "Invoiced"
  ).length;

  const ratedSessions = supervisedSessions.filter((s) => Boolean(s.rating));
  const avgRating =
    ratedSessions.length > 0
      ? (
          ratedSessions.reduce((acc, s) => acc + (s.rating?.stars ?? 0), 0) /
          ratedSessions.length
        ).toFixed(1)
      : null;

  function formatSessionWorkDuration(sess: SessionRecord): string {
    const startIso = sess.expertJoinedAt ?? sess.acceptedAt;
    if (!startIso) return "—";
    if (!sess.endedAt) {
      return sess.status === "Cancelled" ? "Cancelled" : "In Progress";
    }
    const diffSec = Math.max(
      0,
      Math.floor((Date.parse(sess.endedAt) - Date.parse(startIso)) / 1000)
    );
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="surface-panel p-3 border-[var(--accent-red)] text-xs font-mono-tech text-[var(--accent-red)]"
        >
          {error}
        </div>
      )}

      {/* Active LiveKit Video Room */}
      {activeRoomSession && (
        <div className="space-y-3">
          <div className="surface-panel p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CompanyLogo companyName={activeRoomSession.companyName} size="md" />
              <div>
                <div className="font-mono-tech text-xs uppercase text-[var(--ink-secondary)]">
                  {activeRoomSession.companyName} · {activeRoomSession.rigName} ·{" "}
                  {activeRoomSession.cameraAngle}
                </div>
                <div className="text-sm font-medium">
                  {activeRoomSession.issueSummary}
                </div>
              </div>
            </div>

            <div className="font-mono-tech text-xs uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)]">
              STATE: {activeRoomSession.status}
            </div>
          </div>

          <SessionLiveBillingBar
            sessionId={activeRoomSession.sessionId}
            role={role}
          />

          <LiveKitRoomPanel
            sessionId={activeRoomSession.sessionId}
            mode={isExpert ? "expert" : "rig"}
            onLeaveRoom={() => setActiveRoomSessionId(null)}
            onEndSession={() => handleEndSession(activeRoomSession.sessionId)}
          />
        </div>
      )}

      {/* Collapsible Quick Session Launcher */}
      {canRequestFromConsole && rigsState.some((r) => r.devices.length > 0) && (
        <div className="surface-panel p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Radio className="h-4 w-4 text-[var(--ink-secondary)] shrink-0" strokeWidth={1.5} />
              <h2 className="text-sm font-medium truncate">
                New Remote Assistance Request
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowLauncher((prev) => !prev)}
              className="px-3 py-1 rounded-full border border-[var(--border-hairline)] text-[11px] font-mono-tech uppercase hover:border-[var(--border-strong)] shrink-0 cursor-pointer"
            >
              {showLauncher ? "Hide" : "+ New Request"}
            </button>
          </div>

          {showLauncher && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end hairline-t pt-4">
              <div className="md:col-span-3 space-y-1">
                <label
                  htmlFor="sess-rig"
                  className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Paired Rig
                </label>
                <select
                  id="sess-rig"
                  value={selectedRigId}
                  onChange={(e) => {
                    const nextRigId = e.target.value;
                    setSelectedRigId(nextRigId);
                    const nextRig = rigsState.find(
                      (r) => r.rig.rigId === nextRigId
                    );
                    setSelectedDeviceId(nextRig?.devices[0]?.deviceId ?? "");
                  }}
                  className="w-full h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
                >
                  {rigsState
                    .filter((r) => r.devices.length > 0)
                    .map(({ rig }) => (
                      <option key={rig.rigId} value={rig.rigId}>
                        {rig.rigName}
                      </option>
                    ))}
                </select>
              </div>

              <div className="md:col-span-3 space-y-1">
                <label
                  htmlFor="sess-angle"
                  className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Camera Angle
                </label>
                <select
                  id="sess-angle"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
                >
                  {availableDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.cameraAngle}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 space-y-1">
                <label
                  htmlFor="sess-issue"
                  className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Issue Summary
                </label>
                <input
                  id="sess-issue"
                  type="text"
                  value={issueSummary}
                  onChange={(e) => setIssueSummary(e.target.value)}
                  className="w-full h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="button"
                  disabled={requesting || !selectedDeviceId}
                  onClick={handleRequestSession}
                  className="w-full h-9 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  {requesting ? "Sending..." : "Start Call"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Incoming Assistance Queue */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[var(--ink-secondary)]">
            Incoming Queue ({requestedSessions.length})
          </h2>
          <button
            type="button"
            onClick={refreshSessions}
            className="inline-flex items-center gap-1.5 text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Sync</span>
          </button>
        </div>

        {requestedSessions.length === 0 ? (
          <div className="surface-panel p-6 text-center text-xs font-mono-tech text-[var(--ink-secondary)]">
            NO PENDING ASSISTANCE REQUESTS
          </div>
        ) : (
          <div className="space-y-2.5">
            {requestedSessions.map((sess) => (
              <div
                key={sess.sessionId}
                className="surface-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <CompanyLogo companyName={sess.companyName} size="md" />
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tech text-xs font-medium">
                        {sess.companyName} · {sess.rigName}
                      </span>
                      <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)]">
                        {sess.cameraAngle}
                      </span>
                      <span className="font-mono-tech text-[10px] uppercase text-[var(--accent-red)]">
                        REQUESTED
                      </span>
                    </div>
                    <div className="text-sm">{sess.issueSummary}</div>
                    <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
                      {sess.location} · Tech: {sess.technicianName} ·{" "}
                      {sess.sessionId}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isExpert && (
                    <button
                      type="button"
                      disabled={busyId === sess.sessionId}
                      onClick={() => handleAcceptSession(sess.sessionId)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-mono-tech uppercase font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Accept & Join Video</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busyId === sess.sessionId}
                    onClick={() => handleCancelSession(sess.sessionId)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:border-[var(--accent-red)] hover:text-[var(--accent-red)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>{isExpert ? "Decline" : "Cancel"}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active / Connected Sessions */}
      {activeSessions.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[var(--ink-secondary)]">
            Active & Connecting ({activeSessions.length})
          </h2>
          <div className="space-y-2.5">
            {activeSessions.map((sess) => (
              <div
                key={sess.sessionId}
                className="surface-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <CompanyLogo companyName={sess.companyName} size="md" />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tech text-xs font-medium">
                        {sess.companyName} · {sess.rigName}
                      </span>
                      <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)]">
                        {sess.status}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--ink-secondary)]">
                      {sess.issueSummary} · Expert:{" "}
                      {sess.expertName ?? "Assigned"} · Angle: {sess.cameraAngle}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveRoomSessionId(sess.sessionId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-mono-tech uppercase cursor-pointer"
                  >
                    <Video className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Open Video Room</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === sess.sessionId}
                    onClick={() => handleEndSession(sess.sessionId)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--accent-red)] text-white text-xs font-mono-tech uppercase cursor-pointer"
                  >
                    End
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Rig Supervisor / Operations Oversight Log */}
      {isSupervisorOrAdmin && (
        <div className="surface-panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 hairline-b pb-3">
            <div>
              <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                SUPERVISOR OVERSIGHT
              </div>
              <h2 className="text-base font-medium mt-0.5">
                Technician Calls, Connected Experts & Ratings
              </h2>
            </div>

            {uniqueTechnicians.length > 0 && (
              <select
                aria-label="Filter by technician"
                value={techFilter}
                onChange={(e) => setTechFilter(e.target.value)}
                className="h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
              >
                <option value="all">
                  All Technicians ({uniqueTechnicians.length})
                </option>
                {uniqueTechnicians.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Total Requests
              </div>
              <div className="font-mono-tech text-xl mt-1 tabular-nums">
                {supervisedSessions.length}
              </div>
            </div>
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Completed Works
              </div>
              <div className="font-mono-tech text-xl mt-1 tabular-nums">
                {completedWorksCount}
              </div>
            </div>
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Active Technicians
              </div>
              <div className="font-mono-tech text-xl mt-1 tabular-nums">
                {uniqueTechnicians.length}
              </div>
            </div>
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Avg Expert Rating
              </div>
              <div className="font-mono-tech text-xl mt-1 tabular-nums inline-flex items-center gap-1.5">
                <span>{avgRating ? `${avgRating}/5` : "—"}</span>
                {avgRating && (
                  <Star
                    className="h-4 w-4 fill-[var(--ink-primary)]"
                    strokeWidth={1.5}
                  />
                )}
              </div>
            </div>
          </div>

          {supervisedSessions.length === 0 ? (
            <div className="text-xs font-mono-tech text-[var(--ink-secondary)] py-3 text-center">
              NO TECHNICIAN SESSIONS RECORDED YET
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden divide-y divide-[var(--border-hairline)]">
                {supervisedSessions.map((sess) => (
                  <div key={sess.sessionId} className="py-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{sess.technicianName}</span>
                      <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
                        {sess.status}
                      </span>
                    </div>
                    <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
                      {sess.rigName} · {sess.cameraAngle}
                    </div>
                    <div className="text-[11px]">
                      Expert:{" "}
                      <span className="font-medium">
                        {sess.expertName ?? "Awaiting"}
                      </span>{" "}
                      · Time:{" "}
                      <span className="font-mono-tech">
                        {formatSessionWorkDuration(sess)}
                      </span>
                    </div>
                    {sess.rating ? (
                      <div className="inline-flex items-center gap-1 font-mono-tech text-[11px]">
                        <Star
                          className="h-3 w-3 fill-[var(--ink-primary)]"
                          strokeWidth={1.5}
                        />
                        <span>
                          {sess.rating.stars}/5
                          {sess.rating.comment
                            ? ` — ${sess.rating.comment}`
                            : ""}
                        </span>
                      </div>
                    ) : (
                      <div className="font-mono-tech text-[10px] text-[var(--ink-secondary)]">
                        Rating: Pending
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Oversight Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="hairline-b text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                      <th className="py-2 pr-3 font-normal">Technician</th>
                      <th className="py-2 pr-3 font-normal">Rig & Angle</th>
                      <th className="py-2 pr-3 font-normal">Connected Expert</th>
                      <th className="py-2 pr-3 font-normal">Work Time</th>
                      <th className="py-2 pr-3 font-normal">Status</th>
                      <th className="py-2 font-normal text-right">
                        Expert Rating
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                    {supervisedSessions.map((sess) => (
                      <tr key={sess.sessionId}>
                        <td className="py-2.5 pr-3 font-medium">
                          {sess.technicianName}
                        </td>
                        <td className="py-2.5 pr-3 font-mono-tech text-[11px] text-[var(--ink-secondary)]">
                          {sess.rigName} · {sess.cameraAngle}
                        </td>
                        <td className="py-2.5 pr-3">
                          {sess.expertName ?? (
                            <span className="text-[var(--ink-secondary)]">
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono-tech tabular-nums">
                          {formatSessionWorkDuration(sess)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
                            {sess.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono-tech">
                          {sess.rating ? (
                            <span
                              title={sess.rating.comment || undefined}
                              className="inline-flex items-center gap-1"
                            >
                              <Star
                                className="h-3.5 w-3.5 fill-[var(--ink-primary)]"
                                strokeWidth={1.5}
                              />
                              <span>{sess.rating.stars}/5</span>
                            </span>
                          ) : (
                            <span className="text-[var(--ink-secondary)]">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Session History */}
      {closedSessions.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[var(--ink-secondary)]">
            Recent History ({closedSessions.length})
          </h2>
          <div className="surface-panel divide-y divide-[var(--border-hairline)]">
            {closedSessions.map((sess) => (
              <div
                key={sess.sessionId}
                className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CompanyLogo companyName={sess.companyName} size="sm" />
                  <span className="font-mono-tech font-medium shrink-0">
                    {sess.rigName}
                  </span>
                  <span className="font-mono-tech text-[11px] text-[var(--ink-secondary)] shrink-0">
                    ({sess.location})
                  </span>
                  <span className="text-[var(--ink-secondary)] truncate">
                    {sess.technicianName} → {sess.expertName ?? "No expert"} ·{" "}
                    {sess.issueSummary}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {sess.rating && (
                    <span className="inline-flex items-center gap-1 font-mono-tech text-[11px]">
                      <Star
                        className="h-3 w-3 fill-[var(--ink-primary)]"
                        strokeWidth={1.5}
                      />
                      <span>{sess.rating.stars}/5</span>
                    </span>
                  )}
                  <span className="font-mono-tech text-[11px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
                    {sess.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
