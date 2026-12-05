"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  Check,
  Clock,
  Copy,
  CreditCard,
  Plus,
  PowerOff,
  QrCode,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  DEVICE_PLAN_CATALOG,
  type DeviceHoursSummary,
  type RigWithDevices,
} from "@/lib/domain/contracts";

interface GeneratedQrState {
  rigId: string;
  rigName: string;
  pairingCode: string;
  pairingUrl: string;
  qrSvg: string;
  expiresAt: string;
}

interface RigsConsoleProps {
  initialRigs: RigWithDevices[];
  canManageRigs: boolean;
  hoursByDevice?: Record<string, DeviceHoursSummary>;
  canRequestTopup?: boolean;
}

export function RigsConsole({
  initialRigs,
  canManageRigs,
  hoursByDevice = {},
  canRequestTopup = false,
}: RigsConsoleProps) {
  const router = useRouter();
  const [rigs, setRigs] = useState<RigWithDevices[]>(initialRigs);
  const preQrDeviceIdsRef = useRef<Set<string>>(new Set());
  const [hoursMap, setHoursMap] =
    useState<Record<string, DeviceHoursSummary>>(hoursByDevice);
  const [rigName, setRigName] = useState("");
  const [location, setLocation] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyRigId, setBusyRigId] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [qrState, setQrState] = useState<GeneratedQrState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [copied, setCopied] = useState(false);
  const [topupTarget, setTopupTarget] = useState<{
    rigId: string;
    rigName: string;
    deviceId: string;
    label: string;
  } | null>(null);
  const [requestedHours, setRequestedHours] = useState(10);
  const [topupNote, setTopupNote] = useState("Low remaining hours on rig unit");
  const [sendingTopup, setSendingTopup] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!qrState) {
      setSecondsLeft(0);
      return;
    }
    const updateCountdown = () => {
      const diff = Math.max(
        0,
        Math.floor((Date.parse(qrState.expiresAt) - Date.now()) / 1000)
      );
      setSecondsLeft(diff);
    };
    updateCountdown();
    const id = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(id);
  }, [qrState]);

  // While QR pairing modal is open for Billing Admin, poll for the newly paired device and redirect to Monthly Plan Selection
  useEffect(() => {
    if (!qrState || !canManageRigs) return;
    const targetRigId = qrState.rigId;
    const poll = async () => {
      try {
        const res = await fetch("/api/rigs", { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.ok || !Array.isArray(json.data?.rigs)) return;
        const nextRigs = json.data.rigs as RigWithDevices[];
        setRigs(nextRigs);
        const matchRig = nextRigs.find((r) => r.rig.rigId === targetRigId);
        const newDevice = matchRig?.devices.find(
          (d) => !preQrDeviceIdsRef.current.has(d.deviceId)
        );
        if (newDevice) {
          setQrState(null);
          setNotice(
            `Paired "${newDevice.cameraAngle}" (${newDevice.deviceLabel}). Redirecting to Monthly Plan Selection...`
          );
          router.push(`/billing?deviceId=${encodeURIComponent(newDevice.deviceId)}&flow=plan`);
        }
      } catch {
        // Ignore transient poll error
      }
    };
    const id = window.setInterval(poll, 2000);
    return () => window.clearInterval(id);
  }, [qrState, canManageRigs, router]);

  async function refreshRigsList() {
    const [rigsRes, summaryRes] = await Promise.all([
      fetch("/api/rigs", { cache: "no-store" }),
      canRequestTopup
        ? fetch("/api/billing/summary", { cache: "no-store" })
        : Promise.resolve(null),
    ]);
    const rigsJson = await rigsRes.json();
    if (rigsRes.ok && rigsJson.ok) {
      setRigs(rigsJson.data.rigs as RigWithDevices[]);
    }
    if (summaryRes) {
      const summaryJson = await summaryRes.json();
      if (
        summaryRes.ok &&
        summaryJson.ok &&
        Array.isArray(summaryJson.data?.devices)
      ) {
        const nextMap: Record<string, DeviceHoursSummary> = {};
        for (const item of summaryJson.data.devices as Array<{
          device: { deviceId: string };
          summary: DeviceHoursSummary;
        }>) {
          nextMap[item.device.deviceId] = item.summary;
        }
        setHoursMap(nextMap);
      }
    }
  }

  async function handleCreateRig(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/rigs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rigName: rigName.trim(),
          location: location.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to create rig.");
      }
      setRigs((prev) =>
        [...prev, json.data as RigWithDevices].sort((a, b) =>
          a.rig.rigName.localeCompare(b.rig.rigName)
        )
      );
      setRigName("");
      setLocation("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create rig.");
    } finally {
      setCreating(false);
    }
  }

  async function handleGenerateQr(rigId: string, targetRigName: string) {
    setError(null);
    setBusyRigId(rigId);
    setCopied(false);
    try {
      const res = await fetch(`/api/rigs/${rigId}/pairing-code`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to generate QR code.");
      }
      const currentRig = rigs.find((r) => r.rig.rigId === rigId);
      preQrDeviceIdsRef.current = new Set(
        (currentRig?.devices ?? []).map((d) => d.deviceId)
      );
      setQrState({
        rigId,
        rigName: targetRigName,
        pairingCode: json.data.pairingCode,
        pairingUrl: json.data.pairingUrl,
        qrSvg: json.data.qrSvg,
        expiresAt: json.data.expiresAt,
      });
      await refreshRigsList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "QR generation failed.");
    } finally {
      setBusyRigId(null);
    }
  }

  async function handleRevokeDevice(deviceId: string) {
    setError(null);
    setBusyDeviceId(deviceId);
    try {
      const res = await fetch(`/api/devices/${deviceId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to revoke device.");
      }
      await refreshRigsList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke device.");
    } finally {
      setBusyDeviceId(null);
    }
  }

  async function handleDeactivateRig(rigId: string) {
    setError(null);
    setBusyRigId(rigId);
    try {
      const res = await fetch(`/api/rigs/${rigId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "inactive" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to deactivate rig.");
      }
      if (qrState?.rigId === rigId) {
        setQrState(null);
      }
      await refreshRigsList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update rig.");
    } finally {
      setBusyRigId(null);
    }
  }

  async function handleSubmitTopup(e: FormEvent) {
    e.preventDefault();
    if (!topupTarget) return;
    setError(null);
    setNotice(null);
    setSendingTopup(true);
    try {
      const res = await fetch("/api/billing/topup-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rigId: topupTarget.rigId,
          deviceId: topupTarget.deviceId,
          requestedHours,
          note: topupNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to send hour request.");
      }
      setNotice(
        `Sent request for +${requestedHours} hrs on ${topupTarget.rigName} (${topupTarget.label}) to Billing Admin.`
      );
      setTopupTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit request.");
    } finally {
      setSendingTopup(false);
    }
  }

  async function handleCopyCode(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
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

      {notice && (
        <div className="surface-panel p-3 border-[var(--border-strong)] text-xs font-mono-tech">
          {notice}
        </div>
      )}

      {/* Supervisor Dynamic N-Hours Top-up Request Panel */}
      {topupTarget && (
        <form
          onSubmit={handleSubmitTopup}
          className="surface-panel p-4 sm:p-5 space-y-3 border-[var(--border-strong)]"
        >
          <div className="flex items-center justify-between hairline-b pb-2">
            <div>
              <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                REQUEST ADDITIONAL HOURS
              </div>
              <div className="text-sm font-medium mt-0.5">
                {topupTarget.rigName} · {topupTarget.label}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTopupTarget(null)}
              className="text-xs font-mono-tech uppercase underline cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3 space-y-1">
              <label
                htmlFor="req-hours"
                className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Hours Needed (N)
              </label>
              <input
                id="req-hours"
                type="number"
                min={1}
                max={500}
                required
                value={requestedHours}
                onChange={(e) => setRequestedHours(Number(e.target.value) || 1)}
                className="w-full h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] font-mono-tech text-xs"
              />
            </div>
            <div className="sm:col-span-6 space-y-1">
              <label
                htmlFor="req-note"
                className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Operational Note
              </label>
              <input
                id="req-note"
                type="text"
                value={topupNote}
                onChange={(e) => setTopupNote(e.target.value)}
                className="w-full h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={sendingTopup}
                className="w-full h-9 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase cursor-pointer"
              >
                {sendingTopup ? "Sending..." : "Send to Billing"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Active QR Pairing Panel */}
      {qrState && (
        <div className="surface-panel p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center dot-matrix-bg">
          <div className="md:col-span-4 flex justify-center">
            <div
              aria-label={`QR pairing code for ${qrState.rigName}`}
              className="p-3 bg-white border border-[var(--border-strong)] rounded-[4px] w-48 h-48 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
              dangerouslySetInnerHTML={{ __html: qrState.qrSvg }}
            />
          </div>

          <div className="md:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 hairline-b pb-3">
              <div>
                <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                  ONE-TIME ANGLE PAIRING TOKEN
                </div>
                <h2 className="text-lg font-medium mt-0.5">
                  {qrState.rigName}
                </h2>
              </div>
              <span
                className={`font-mono-tech text-xs uppercase px-2.5 py-1 rounded-[2px] border ${
                  secondsLeft > 0
                    ? "border-[var(--border-strong)] bg-[var(--bg-surface)]"
                    : "border-[var(--accent-red)] text-[var(--accent-red)]"
                }`}
              >
                {secondsLeft > 0 ? `EXPIRES IN ${secondsLeft}s` : "EXPIRED"}
              </span>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Pairing Code (Single Use · Adds New Glasses / Camera Angle)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="w-full sm:w-auto sm:flex-1 px-3 py-2 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] font-mono-tech text-xs break-all select-all">
                  {qrState.pairingCode}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyCode(qrState.pairingCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
                <Link
                  href={`/rig?code=${encodeURIComponent(qrState.pairingCode)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-mono-tech uppercase hover:opacity-90"
                >
                  Open in /rig HUD
                </Link>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
              <span>
                Scan from smart glasses or mobile `/rig` to attach an additional
                camera angle to {qrState.rigName}.
              </span>
              <button
                type="button"
                onClick={() => setQrState(null)}
                className="font-mono-tech uppercase underline hover:text-[var(--ink-primary)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Rigs Inventory */}
        <div
          className={`${
            canManageRigs ? "lg:col-span-8" : "lg:col-span-12"
          } space-y-4`}
        >
          {!canManageRigs && canRequestTopup && (
            <div className="surface-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                  Supervisor Single-Rig Scope · {rigs[0]?.rig.rigName ?? "Unassigned Rig"}
                </div>
                <div className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  You oversee {rigs[0]?.rig.rigName ?? "your assigned rig"} only (Billing Admin manages fleet rigs &amp; adding/removing devices). View total hours left below or request hours.
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                  Total Hours Left
                </div>
                <div className="font-mono-tech text-xl tabular-nums">
                  {(
                    Object.values(hoursMap).reduce(
                      (sum, h) => sum + (h?.totalMinutesRemaining ?? 0),
                      0
                    ) / 60
                  ).toFixed(2)}
                  h
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-xs uppercase text-[var(--ink-secondary)]">
              {rigs.length} {rigs.length === 1 ? "RIG" : "RIGS"} IN TENANT
            </span>
            <button
              type="button"
              onClick={refreshRigsList}
              className="inline-flex items-center gap-1.5 text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Refresh</span>
            </button>
          </div>

          {rigs.length === 0 ? (
            <div className="surface-panel p-8 text-center space-y-2">
              <div className="font-medium text-sm">No Rigs Registered Yet</div>
              <p className="text-xs text-[var(--ink-secondary)]">
                Create your first offshore rig to generate a QR pairing code.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {rigs.map(({ rig, devices }) => (
                <div key={rig.rigId} className="surface-panel p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tech text-sm font-medium">
                          {rig.rigName}
                        </span>
                        <span
                          className={`font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border ${
                            rig.status === "paired"
                              ? "border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]"
                              : rig.status === "inactive"
                                ? "border-[var(--accent-red)] text-[var(--accent-red)]"
                                : "border-[var(--border-hairline)] text-[var(--ink-secondary)]"
                          }`}
                        >
                          {rig.status}
                        </span>
                        <span className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                          {devices.length}{" "}
                          {devices.length === 1 ? "ANGLE" : "ANGLES"}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--ink-secondary)]">
                        {rig.location} ·{" "}
                        <span className="font-mono-tech">{rig.rigId}</span>
                      </div>
                    </div>

                    {canManageRigs && rig.status !== "inactive" && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyRigId === rig.rigId}
                          onClick={() =>
                            handleGenerateQr(rig.rigId, rig.rigName)
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--ink-primary)] text-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-mono-tech uppercase hover:opacity-90 disabled:opacity-40 cursor-pointer"
                        >
                          <QrCode className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>
                            {devices.length > 0
                              ? "+ Pair Angle (QR)"
                              : "Generate QR"}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={busyRigId === rig.rigId}
                          onClick={() => handleDeactivateRig(rig.rigId)}
                          title="Deactivate rig"
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:border-[var(--accent-red)] hover:text-[var(--accent-red)] disabled:opacity-40 cursor-pointer"
                        >
                          <PowerOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Deactivate</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Paired Glasses / Camera Angles List */}
                  {devices.length > 0 ? (
                    <div className="surface-panel-alt divide-y divide-[var(--border-hairline)]">
                      {devices.map((dev, index) => (
                        <div
                          key={dev.deviceId}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Camera
                              className="h-3.5 w-3.5 text-[var(--ink-secondary)] shrink-0"
                              strokeWidth={1.5}
                            />
                            <span className="font-mono-tech text-[10px] uppercase px-1.5 py-0.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                              CAM {String(index + 1).padStart(2, "0")} ·{" "}
                              {dev.cameraAngle}
                            </span>
                            <span className="font-medium truncate">
                              {dev.deviceLabel}
                            </span>
                            <span className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                              ({dev.deviceType})
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {canRequestTopup && (
                              <>
                                <span className="font-mono-tech text-[11px] px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                                  {(
                                    (hoursMap[dev.deviceId]
                                      ?.totalMinutesRemaining ?? 0) / 60
                                  ).toFixed(2)}
                                  h left
                                </span>
                                {hoursMap[dev.deviceId]?.planTier && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTopupTarget({
                                        rigId: rig.rigId,
                                        rigName: rig.rigName,
                                        deviceId: dev.deviceId,
                                        label: dev.cameraAngle,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)] font-mono-tech text-[10px] uppercase hover:bg-[var(--bg-surface)] cursor-pointer"
                                  >
                                    <Clock className="h-3 w-3" strokeWidth={1.5} />
                                    <span>Request Hrs</span>
                                  </button>
                                )}
                              </>
                            )}
                            {canManageRigs && (
                              <>
                                {!hoursMap[dev.deviceId]?.planTier ? (
                                  <Link
                                    href={`/billing?deviceId=${encodeURIComponent(dev.deviceId)}&flow=plan`}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-[10px] uppercase hover:opacity-90"
                                  >
                                    <CreditCard className="h-3 w-3" strokeWidth={1.5} />
                                    <span>Select Plan (10h/25h/50h)</span>
                                  </Link>
                                ) : (
                                  <Link
                                    href={`/billing?deviceId=${encodeURIComponent(dev.deviceId)}&flow=credits`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] font-mono-tech text-[10px] uppercase hover:border-[var(--border-strong)]"
                                  >
                                    <span>
                                      {
                                        DEVICE_PLAN_CATALOG[
                                          hoursMap[dev.deviceId]!.planTier!
                                        ].includedHours
                                      }
                                      h/mo · +Credits
                                    </span>
                                  </Link>
                                )}
                                <button
                                  type="button"
                                  disabled={busyDeviceId === dev.deviceId}
                                  onClick={() => handleRevokeDevice(dev.deviceId)}
                                  title="Revoke this camera angle"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)] hover:border-[var(--accent-red)] hover:text-[var(--accent-red)] disabled:opacity-40 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                                  <span>Revoke</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="surface-panel-alt px-3.5 py-2.5 text-xs font-mono-tech text-[var(--ink-secondary)]">
                      NO GLASSES / CAMERA ANGLES PAIRED YET
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Create Rig Panel */}
        {canManageRigs && (
          <div className="lg:col-span-4 surface-panel p-5 space-y-4">
            <div className="flex items-center gap-2 hairline-b pb-3">
              <Plus className="h-4 w-4 text-[var(--ink-secondary)]" strokeWidth={1.5} />
              <h2 className="text-base font-medium">Register Oil Rig</h2>
            </div>

            <form onSubmit={handleCreateRig} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="rig-name"
                  className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Rig Identifier / Name
                </label>
                <input
                  id="rig-name"
                  type="text"
                  required
                  value={rigName}
                  onChange={(e) => setRigName(e.target.value)}
                  placeholder="PRELUDE FLNG"
                  className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm font-mono-tech focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="rig-location"
                  className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Offshore Block / Location
                </label>
                <input
                  id="rig-location"
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Browse Basin, AU"
                  className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full h-10 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase tracking-wider font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {creating ? "Creating..." : "Create Rig"}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
