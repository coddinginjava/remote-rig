"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import jsQR from "jsqr";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  QrCode,
  Radio,
  Star,
  Unlink,
  X,
} from "lucide-react";
import {
  ROLE_LABELS,
  type Device,
  type DeviceType,
  type Rig,
  type RigWithDevices,
  type Role,
  type SessionRecord,
} from "@/lib/domain/contracts";
import { CompanyLogo } from "@/components/company-logo";
import { LiveKitRoomPanel } from "@/components/livekit-room-panel";
import { SessionLiveBillingBar } from "@/components/session-live-billing-bar";
import { ThemeToggle } from "@/components/theme-toggle";

const STORAGE_DEVICE_KEY = "remoterig_paired_device_id";
const STORAGE_SESSION_KEY = "remoterig_active_session_id";

const ANGLE_PRESETS = [
  "Primary Helmet POV",
  "Valve Manifold Angle",
  "Control Panel Close-up",
  "BOP Stack Side Angle",
  "Wide Deck Overview",
] as const;

interface RigHudClientProps {
  companyName: string;
  role: Role;
  userId: string;
  afterHoursWindow: string;
  initialPairingCode: string;
  initialPaired: {
    device: Device;
    rig: Rig;
    siblingDevices: Device[];
  } | null;
  initialTotalMinutes: number;
  tenantRigs: RigWithDevices[];
}

export function RigHudClient({
  companyName,
  role,
  userId,
  afterHoursWindow,
  initialPairingCode,
  initialPaired,
  initialTotalMinutes,
  tenantRigs,
}: RigHudClientProps) {
  const [paired, setPaired] = useState<{
    device: Device;
    rig: Rig;
    siblingDevices: Device[];
  } | null>(initialPaired);
  const [rigsList, setRigsList] = useState<RigWithDevices[]>(tenantRigs);
  const [totalMinutes, setTotalMinutes] = useState<number>(initialTotalMinutes);
  const [pairingCode, setPairingCode] = useState(initialPairingCode);
  const [deviceType, setDeviceType] = useState<DeviceType>("mobile_web");
  const [cameraAngle, setCameraAngle] = useState<string>(ANGLE_PRESETS[0]);
  const [deviceLabel, setDeviceLabel] = useState("Mobile Field Camera");
  const [issueSummary, setIssueSummary] = useState(
    "Need remote engineer inspection on rig unit"
  );
  const [activeSession, setActiveSession] = useState<SessionRecord | null>(null);
  const [ratingStars, setRatingStars] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState("");
  const [submittingRating, setSubmittingRating] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [requestingCall, setRequestingCall] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const refreshRigsList = useCallback(async () => {
    try {
      const res = await fetch("/api/rigs", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.data?.rigs)) {
        setRigsList(json.data.rigs as RigWithDevices[]);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  const syncDeviceAndRigs = useCallback(async () => {
    await refreshRigsList();
    if (!paired) return;
    try {
      const res = await fetch(
        `/api/devices/current?deviceId=${encodeURIComponent(paired.device.deviceId)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data) return;

      if (!json.data.paired || !json.data.device || !json.data.rig) {
        window.localStorage.removeItem(STORAGE_DEVICE_KEY);
        window.localStorage.removeItem(STORAGE_SESSION_KEY);
        setPaired(null);
        setTotalMinutes(0);
        setActiveSession((prev) =>
          prev && prev.status === "Requested" ? null : prev
        );
        setStatusMessage(null);
        setError("This device was removed or revoked by an administrator.");
        return;
      }

      setPaired({
        device: json.data.device as Device,
        rig: json.data.rig as Rig,
        siblingDevices: (json.data.siblingDevices ?? [json.data.device]) as Device[],
      });
      if (typeof json.data.totalMinutesRemaining === "number") {
        setTotalMinutes(json.data.totalMinutesRemaining);
      }
    } catch {
      // Ignore transient sync errors
    }
  }, [paired, refreshRigsList]);

  useEffect(() => {
    if (initialPaired) {
      window.localStorage.setItem(STORAGE_DEVICE_KEY, initialPaired.device.deviceId);
      return;
    }
    const savedId = window.localStorage.getItem(STORAGE_DEVICE_KEY);
    if (!savedId) return;

    fetch(`/api/devices/current?deviceId=${encodeURIComponent(savedId)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.ok && json.data?.paired && json.data.device && json.data.rig) {
          setPaired({
            device: json.data.device,
            rig: json.data.rig,
            siblingDevices: json.data.siblingDevices ?? [json.data.device],
          });
          if (typeof json.data.totalMinutesRemaining === "number") {
            setTotalMinutes(json.data.totalMinutesRemaining);
          }
        } else {
          window.localStorage.removeItem(STORAGE_DEVICE_KEY);
        }
      })
      .catch(() => {});
  }, [initialPaired]);

  // Live-sync paired device revocation & available hours whenever not in a live video room
  useEffect(() => {
    const inLiveCall =
      activeSession?.status === "Accepted" ||
      activeSession?.status === "Connecting" ||
      activeSession?.status === "Active" ||
      activeSession?.status === "Paused" ||
      activeSession?.status === "Reconnecting";
    if (inLiveCall) return;

    const intervalId = window.setInterval(() => {
      void syncDeviceAndRigs();
    }, 3000);
    const onFocus = () => {
      void syncDeviceAndRigs();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
    };
  }, [activeSession?.status, syncDeviceAndRigs]);

  // Restore active session on reload
  useEffect(() => {
    const savedSessId = window.localStorage.getItem(STORAGE_SESSION_KEY);
    if (!savedSessId) return;
    fetch(`/api/sessions/${savedSessId}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.ok && json.data?.session) {
          const s = json.data.session as SessionRecord;
          if (
            s.status === "Requested" ||
            s.status === "Accepted" ||
            s.status === "Connecting" ||
            s.status === "Active"
          ) {
            setActiveSession(s);
          } else {
            window.localStorage.removeItem(STORAGE_SESSION_KEY);
          }
        } else {
          window.localStorage.removeItem(STORAGE_SESSION_KEY);
        }
      })
      .catch(() => {});
  }, []);

  const pollActiveSession = useCallback(async () => {
    if (!activeSession) return;
    try {
      const res = await fetch(`/api/sessions/${activeSession.sessionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.ok && json.data?.session) {
        const updated = json.data.session as SessionRecord;
        setActiveSession(updated);
        if (
          updated.status === "Ended" ||
          updated.status === "Cancelled" ||
          updated.status === "Failed"
        ) {
          window.localStorage.removeItem(STORAGE_SESSION_KEY);
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession) return;
    const id = window.setInterval(pollActiveSession, 2000);
    return () => window.clearInterval(id);
  }, [activeSession, pollActiveSession]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function submitPairing(codeToSubmit: string) {
    setError(null);
    setStatusMessage(null);
    setPairing(true);
    try {
      const res = await fetch("/api/devices/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairingCode: codeToSubmit.trim(),
          deviceType,
          deviceLabel: deviceLabel.trim() || undefined,
          cameraAngle: cameraAngle.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Device pairing failed.");
      }
      const nextPaired = json.data as {
        device: Device;
        rig: Rig;
        siblingDevices: Device[];
      };
      window.localStorage.setItem(
        STORAGE_DEVICE_KEY,
        nextPaired.device.deviceId
      );
      setPaired(nextPaired);
      setPairingCode("");
      setStatusMessage(
        `Paired as "${nextPaired.device.cameraAngle}" on ${nextPaired.rig.rigName}.`
      );
      void refreshRigsList();
      fetch(
        `/api/devices/current?deviceId=${encodeURIComponent(nextPaired.device.deviceId)}`,
        { cache: "no-store" }
      )
        .then((r) => r.json())
        .then((d) => {
          if (d?.ok && typeof d.data?.totalMinutesRemaining === "number") {
            setTotalMinutes(d.data.totalMinutesRemaining);
          }
        })
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setPairing(false);
    }
  }

  async function handleFormPair(e: FormEvent) {
    e.preventDefault();
    await submitPairing(pairingCode);
  }

  async function handleSelectExistingDevice(deviceId: string) {
    setError(null);
    setStatusMessage(null);
    setPairing(true);
    try {
      const res = await fetch("/api/devices/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.paired) {
        throw new Error(json?.error?.message ?? "Could not select device.");
      }
      const nextPaired = {
        device: json.data.device as Device,
        rig: json.data.rig as Rig,
        siblingDevices: (json.data.siblingDevices ?? [json.data.device]) as Device[],
      };
      window.localStorage.setItem(STORAGE_DEVICE_KEY, nextPaired.device.deviceId);
      setPaired(nextPaired);
      if (typeof json.data.totalMinutesRemaining === "number") {
        setTotalMinutes(json.data.totalMinutesRemaining);
      }
      void refreshRigsList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch device.");
      void refreshRigsList();
    } finally {
      setPairing(false);
    }
  }

  async function handleUnpair() {
    setError(null);
    await fetch("/api/devices/current", { method: "DELETE" });
    window.localStorage.removeItem(STORAGE_DEVICE_KEY);
    setPaired(null);
    setTotalMinutes(0);
    setActiveSession(null);
    setStatusMessage(null);
    void refreshRigsList();
  }

  async function handleStartAssistance() {
    if (!paired) return;
    setError(null);
    setStatusMessage(null);
    setRequestingCall(true);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rigId: paired.rig.rigId,
          deviceId: paired.device.deviceId,
          issueSummary:
            issueSummary.trim() || "Remote technical assistance requested",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        const errCode = json?.error?.code;
        if (
          errCode === "DEVICE_NOT_PAIRED" ||
          errCode === "DEVICE_NOT_FOUND" ||
          errCode === "RIG_NOT_FOUND"
        ) {
          window.localStorage.removeItem(STORAGE_DEVICE_KEY);
          await fetch("/api/devices/current", { method: "DELETE" });
          setPaired(null);
          setTotalMinutes(0);
          void refreshRigsList();
        }
        throw new Error(json?.error?.message ?? "Could not start assistance.");
      }
      const sess = json.data.session as SessionRecord;
      window.localStorage.setItem(STORAGE_SESSION_KEY, sess.sessionId);
      setActiveSession(sess);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start session.");
    } finally {
      setRequestingCall(false);
    }
  }

  async function handleSubmitRating(e: FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setError(null);
    setSubmittingRating(true);
    try {
      const res = await fetch(
        `/api/sessions/${activeSession.sessionId}/rating`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stars: ratingStars,
            comment: ratingComment.trim(),
          }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to submit rating.");
      }
      setActiveSession(json.data.session as SessionRecord);
      setRatingComment("");
      setStatusMessage(`Rated ${ratingStars}/5 stars for ${activeSession.expertName ?? "expert"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save rating.");
    } finally {
      setSubmittingRating(false);
    }
  }

  async function handleCancelOrEndSession() {
    if (!activeSession) return;
    setError(null);
    const endpoint =
      activeSession.status === "Requested"
        ? `/api/sessions/${activeSession.sessionId}/cancel`
        : `/api/sessions/${activeSession.sessionId}/end`;
    try {
      const res = await fetch(endpoint, { method: "POST" });
      const json = await res.json();
      if (res.ok && json.ok) {
        setActiveSession(json.data.session as SessionRecord);
        window.localStorage.removeItem(STORAGE_SESSION_KEY);
      }
    } catch {
      setError("Failed to close session cleanly.");
    }
  }

  const stopCameraQrScan = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanning(false);
  }, []);

  async function startCameraQrScan() {
    setError(null);
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError(
        "Camera access requires HTTPS or localhost. Open via the HTTPS tunnel URL, or paste the code below."
      );
      return;
    }

    const constraintsList: MediaStreamConstraints[] = [
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      { video: { facingMode: "user" }, audio: false },
      { video: true, audio: false },
    ];

    let stream: MediaStream | null = null;
    let lastErr: unknown = null;

    for (const constraints of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!stream) {
      setScanning(false);
      const name = lastErr instanceof Error ? lastErr.name : "";
      const msg = lastErr instanceof Error ? lastErr.message : "Camera unavailable";
      setError(
        `QR Camera blocked (${name || "Error"}: ${msg}). Close other camera apps/tabs or paste the RRP-... code below.`
      );
      return;
    }

    streamRef.current = stream;
    setScanning(true);
  }

  // Attach camera stream AFTER <video> mounts when scanning === true
  useEffect(() => {
    if (!scanning || !streamRef.current || !videoRef.current) return;

    const videoEl = videoRef.current;
    let cancelled = false;
    let rafId = 0;

    videoEl.srcObject = streamRef.current;
    videoEl.play().catch(() => {});

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const HasDetector = "BarcodeDetector" in window;
    const detector = HasDetector
      ? new (
          window as unknown as {
            BarcodeDetector: new (opts: { formats: string[] }) => {
              detect: (
                source: HTMLVideoElement
              ) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector({ formats: ["qr_code"] })
      : null;

    const tick = async () => {
      if (cancelled || !streamRef.current) return;

      try {
        let found: string | undefined;

        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          if (detector) {
            const codes = await detector.detect(videoEl);
            found = codes[0]?.rawValue;
          }

          if (!found && ctx) {
            canvas.width = videoEl.videoWidth;
            canvas.height = videoEl.videoHeight;
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height);
            found = decoded?.data;
          }
        }

        if (found) {
          stopCameraQrScan();
          setPairingCode(found);
          await submitPairing(found);
          return;
        }
      } catch {
        // Keep scanning frames
      }

      if (!cancelled) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning, stopCameraQrScan]);

  const isVideoSessionActive =
    activeSession &&
    (activeSession.status === "Accepted" ||
      activeSession.status === "Connecting" ||
      activeSession.status === "Active" ||
      activeSession.status === "Paused" ||
      activeSession.status === "Reconnecting");

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex flex-col max-w-md mx-auto border-x border-[var(--border-hairline)]">
      {/* Mobile Rig HUD Top Bar */}
      <header className="h-14 px-4 hairline-b bg-[var(--bg-surface)] flex items-center justify-between gap-2">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Console</span>
        </Link>

        <span className="font-dot text-sm tracking-widest uppercase">
          RIG HUD // 06
        </span>

        <ThemeToggle />
      </header>

      {/* High-Contrast Glanceable Body */}
      <main className="flex-1 p-3 sm:p-4 flex flex-col justify-between gap-3 dot-matrix-bg">
        <div className="space-y-3">
          {/* Compact Active-Call Strip OR Paired/Standby Header */}
          {isVideoSessionActive && activeSession ? (
            <SessionLiveBillingBar
              sessionId={activeSession.sessionId}
              role={role}
              compact
            />
          ) : (
            <div className="surface-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-mono-tech text-xs uppercase">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      paired
                        ? "bg-[var(--ink-primary)]"
                        : "bg-[var(--ink-secondary)]"
                    }`}
                  />
                  {activeSession
                    ? `${activeSession.status.toUpperCase()} // ${paired?.rig.rigName ?? ""}`
                    : paired
                      ? `PAIRED // ${paired.rig.rigName}`
                      : "STANDBY // UNPAIRED"}
                </span>
                <span className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
                  {ROLE_LABELS[role]}
                </span>
              </div>

              <div className="hairline-t pt-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)] truncate">
                    {paired ? paired.rig.location : "Contractor Tenant"}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <CompanyLogo companyName={companyName} size="sm" />
                    <span className="text-base font-medium truncate">
                      {companyName}
                    </span>
                  </div>
                  {paired && (
                    <div className="mt-2">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] font-mono-tech text-[11px] uppercase">
                        <Camera className="h-3 w-3" strokeWidth={1.5} />
                        <span>{paired.device.cameraAngle}</span>
                      </span>
                    </div>
                  )}
                </div>

                {paired && !activeSession && (
                  <button
                    type="button"
                    onClick={handleUnpair}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-hairline)] text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer shrink-0"
                  >
                    <Unlink className="h-3 w-3" strokeWidth={1.5} />
                    <span>Switch</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {statusMessage && (
            <div className="surface-panel p-3 flex items-center gap-2 text-xs font-mono-tech border-[var(--border-strong)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>{statusMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="surface-panel p-3 border-[var(--accent-red)] text-xs font-mono-tech text-[var(--accent-red)]"
            >
              {error}
            </div>
          )}

          {/* Live Video Stage when Accepted / Connecting */}
          {isVideoSessionActive && activeSession && (
            <LiveKitRoomPanel
              sessionId={activeSession.sessionId}
              mode="rig"
              onEndSession={handleCancelOrEndSession}
            />
          )}

          {/* Waiting for Expert Acceptance */}
          {activeSession && activeSession.status === "Requested" && (
            <div className="surface-panel p-5 space-y-3">
              <div className="font-dot text-xs uppercase text-[var(--accent-red)]">
                AWAITING REMOTERIG EXPERT...
              </div>
              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                Support request{" "}
                <code className="font-mono-tech text-[var(--ink-primary)]">
                  {activeSession.sessionId}
                </code>{" "}
                is queued for RemoteRig engineers. Video starts automatically
                once accepted.
              </p>
              <button
                type="button"
                onClick={handleCancelOrEndSession}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:border-[var(--accent-red)] hover:text-[var(--accent-red)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Cancel Request</span>
              </button>
            </div>
          )}

          {/* Post-Call 5-Star Rating & Session Ended Confirmation */}
          {activeSession &&
            (activeSession.status === "Ended" ||
              activeSession.status === "Cancelled") && (
              <div className="surface-panel p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-xs uppercase">
                    Session {activeSession.status}
                    {activeSession.expertName
                      ? ` · ${activeSession.expertName}`
                      : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSession(null);
                      setRatingStars(5);
                      setRatingComment("");
                    }}
                    className="px-3 py-1 rounded-full border border-[var(--border-strong)] text-xs font-mono-tech uppercase cursor-pointer"
                  >
                    Ready New Call
                  </button>
                </div>

                {activeSession.status === "Ended" &&
                  activeSession.expertId &&
                  !activeSession.rating && (
                    <form
                      onSubmit={handleSubmitRating}
                      className="hairline-t pt-3 space-y-3"
                    >
                      <div className="font-dot text-xs uppercase text-[var(--ink-secondary)]">
                        RATE REMOTERIG EXPERT ({ratingStars}/5)
                      </div>

                      <div className="flex items-center gap-2">
                        {[1, 2, 3, 4, 5].map((starVal) => (
                          <button
                            key={starVal}
                            type="button"
                            aria-label={`Rate ${starVal} stars`}
                            onClick={() => setRatingStars(starVal)}
                            className="p-1.5 rounded-[3px] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] cursor-pointer"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                starVal <= ratingStars
                                  ? "fill-[var(--ink-primary)] text-[var(--ink-primary)]"
                                  : "text-[var(--ink-secondary)]"
                              }`}
                              strokeWidth={1.5}
                            />
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        value={ratingComment}
                        onChange={(e) => setRatingComment(e.target.value)}
                        placeholder="Optional feedback on remote guidance..."
                        className="w-full h-9 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
                      />

                      <button
                        type="submit"
                        disabled={submittingRating}
                        className="w-full h-10 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase tracking-wider font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        {submittingRating ? "Saving Rating..." : "Submit 5-Star Rating"}
                      </button>
                    </form>
                  )}

                {activeSession.rating && (
                  <div className="hairline-t pt-2.5 flex items-center justify-between gap-2 text-xs font-mono-tech">
                    <span className="inline-flex items-center gap-1.5">
                      <Star
                        className="h-3.5 w-3.5 fill-[var(--ink-primary)]"
                        strokeWidth={1.5}
                      />
                      <span>
                        RATED {activeSession.rating.stars}/5
                        {activeSession.rating.comment
                          ? ` — ${activeSession.rating.comment}`
                          : ""}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}

          {/* Timer & Total Hours Readout Block (only when paired & not inside compact video HUD) */}
          {paired && !isVideoSessionActive && (
            <div className="surface-panel p-4 flex items-center justify-between gap-4">
              <div>
                <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                  Total Hours Available
                </div>
                <div className="font-mono-tech text-2xl tracking-tight tabular-nums mt-0.5">
                  {(totalMinutes / 60).toFixed(2)} hrs
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
                  After-Hours UTC
                </div>
                <div className="font-mono-tech text-xs mt-1">
                  {afterHoursWindow}
                </div>
              </div>
            </div>
          )}

          {/* Already-Paired Rigs Quick Picker + Optional New QR Pairing */}
          {!paired && (
            <div className="space-y-3">
              {rigsList.some((r) =>
                r.devices.some((d) =>
                  role === "technician" ? d.pairedByUserId === userId : true
                )
              ) && !initialPairingCode && (
                <div className="surface-panel p-4 space-y-3">
                  <div className="hairline-b pb-2">
                    <div className="font-mono-tech text-xs uppercase">
                      Select Already-Paired Rig
                    </div>
                    <p className="text-[11px] text-[var(--ink-secondary)] mt-0.5">
                      One-time QR pairing already completed—tap to connect and
                      request assistance.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {rigsList
                      .map((item) => ({
                        ...item,
                        devices: item.devices.filter((d) =>
                          role === "technician"
                            ? d.pairedByUserId === userId
                            : true
                        ),
                      }))
                      .filter((r) => r.devices.length > 0)
                      .map(({ rig, devices }) =>
                        devices.map((dev) => (
                          <button
                            key={dev.deviceId}
                            type="button"
                            disabled={pairing}
                            onClick={() =>
                              handleSelectExistingDevice(dev.deviceId)
                            }
                            className="w-full text-left p-3 surface-panel-alt hover:border-[var(--border-strong)] flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-tech text-xs font-medium truncate">
                                {rig.rigName} · {dev.cameraAngle}
                              </div>
                              <div className="text-[11px] text-[var(--ink-secondary)] truncate">
                                {rig.location} · {dev.deviceLabel}
                              </div>
                            </div>
                            <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)] shrink-0">
                              Connect
                            </span>
                          </button>
                        ))
                      )}
                  </div>
                </div>
              )}

              <div className="surface-panel p-4 space-y-4">
              <div className="flex items-center justify-between hairline-b pb-2.5">
                <div className="flex items-center gap-2 font-mono-tech text-xs uppercase">
                  <QrCode className="h-4 w-4" strokeWidth={1.5} />
                  <span>Pair New Device (One-Time QR)</span>
                </div>

                {!scanning ? (
                  <button
                    type="button"
                    onClick={startCameraQrScan}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-hairline)] text-[11px] font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Scan QR</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCameraQrScan}
                    className="px-2.5 py-1 rounded-full border border-[var(--accent-red)] text-[11px] font-mono-tech uppercase text-[var(--accent-red)] cursor-pointer"
                  >
                    Stop Camera
                  </button>
                )}
              </div>

              {scanning && (
                <div className="space-y-1.5">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-56 object-cover rounded-[3px] border border-[var(--border-strong)] bg-black"
                  />
                  <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)] text-center">
                    POINT CAMERA AT QR CODE ON /RIGS
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[3px] border border-[var(--accent-red)] bg-[var(--bg-surface-alt)] text-[11px] font-mono-tech text-[var(--accent-red)]"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleFormPair} className="space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="pairing-code"
                    className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                  >
                    Pairing Code or URL
                  </label>
                  <input
                    id="pairing-code"
                    type="text"
                    required
                    value={pairingCode}
                    onChange={(e) => setPairingCode(e.target.value)}
                    placeholder="RRP-..."
                    className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] font-mono-tech text-xs focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="camera-angle"
                    className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                  >
                    Camera Angle
                  </label>
                  <select
                    id="camera-angle"
                    value={cameraAngle}
                    onChange={(e) => setCameraAngle(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
                  >
                    {ANGLE_PRESETS.map((angle) => (
                      <option key={angle} value={angle}>
                        {angle}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="device-type"
                      className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                    >
                      Client Type
                    </label>
                    <select
                      id="device-type"
                      value={deviceType}
                      onChange={(e) =>
                        setDeviceType(e.target.value as DeviceType)
                      }
                      className="w-full h-9 px-2 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
                    >
                      <option value="mobile_web">Mobile Web</option>
                      <option value="smart_glasses">Smart Glasses</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="device-label"
                      className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                    >
                      Device Label
                    </label>
                    <input
                      id="device-label"
                      type="text"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={pairing || !pairingCode.trim()}
                  className="w-full h-11 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase tracking-widest font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  {pairing ? "Verifying Token..." : "Confirm Angle Pairing"}
                </button>
              </form>
              </div>
            </div>
          )}

          {/* Issue note before requesting assistance */}
          {paired && !activeSession && (
            <div className="surface-panel p-4 space-y-2">
              <label
                htmlFor="hud-issue"
                className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Fault / Inspection Note
              </label>
              <input
                id="hud-issue"
                type="text"
                value={issueSummary}
                onChange={(e) => setIssueSummary(e.target.value)}
                className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
          )}
        </div>

        {/* Thumb-Friendly Primary Control */}
        {!activeSession && (
          <div className="space-y-2 pb-2">
            <button
              type="button"
              disabled={!paired || requestingCall}
              onClick={handleStartAssistance}
              className="w-full h-14 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-sm uppercase tracking-widest font-medium inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              <Radio className="h-4 w-4" strokeWidth={1.5} />
              <span>
                {!paired
                  ? "Pair Rig First"
                  : requestingCall
                    ? "Requesting Expert..."
                    : "Start Assistance"}
              </span>
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
