"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isTrackReference,
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionState,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from "@livekit/components-react";
import { ConnectionState, LocalVideoTrack, Track } from "livekit-client";
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Video,
} from "lucide-react";

interface LiveKitRoomPanelProps {
  sessionId: string;
  mode: "expert" | "rig";
  onLeaveRoom?: () => void;
  onEndSession?: () => void;
}

function connectionBadgeLabel(state: ConnectionState): string {
  switch (state) {
    case ConnectionState.Connected:
      return "CONNECTED";
    case ConnectionState.Connecting:
      return "CONNECTING";
    case ConnectionState.Reconnecting:
      return "RECONNECTING";
    case ConnectionState.SignalReconnecting:
      return "SIGNAL RECONNECTING";
    case ConnectionState.Disconnected:
    default:
      return "DISCONNECTED";
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function LiveKitStage({
  sessionId,
  mode,
  roomName,
  onLeaveRoom,
  onEndSession,
  onMediaWarning,
}: {
  sessionId: string;
  mode: "expert" | "rig";
  roomName: string;
  onLeaveRoom?: () => void;
  onEndSession?: () => void;
  onMediaWarning: (msg: string | null) => void;
}) {
  const connectionState = useConnectionState();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } =
    useLocalParticipant();
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: false },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    mode === "rig" ? "environment" : "user"
  );
  const [toggling, setToggling] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [preferLocalPrimary, setPreferLocalPrimary] = useState(mode === "rig");
  const mediaInitializedRef = useRef(false);

  const enableCameraWithFallback = useCallback(
    async (preferredFacing: "environment" | "user") => {
      onMediaWarning(null);
      setCameraFailed(false);

      // Attempt 1: Preferred camera at mobile-safe 640x480
      try {
        await localParticipant.setCameraEnabled(true, {
          facingMode: preferredFacing,
          resolution: { width: 640, height: 480 },
        });
        setFacingMode(preferredFacing);
        return true;
      } catch {
        // Android Chrome often needs a short delay if camera was just released
        await sleep(450);
      }

      // Attempt 2: Unconstrained default camera (lets Android pick any free camera)
      try {
        await localParticipant.setCameraEnabled(true);
        return true;
      } catch (err2) {
        const altFacing =
          preferredFacing === "environment" ? "user" : "environment";
        try {
          await localParticipant.setCameraEnabled(true, {
            facingMode: altFacing,
          });
          setFacingMode(altFacing);
          return true;
        } catch {
          const msg =
            err2 instanceof Error
              ? err2.message
              : "Could not start camera source";
          setCameraFailed(true);
          onMediaWarning(
            `Camera unavailable (${msg}). Audio remains active — close any other app using the camera, check Chrome Camera permission in Android Settings, then tap Retry Cam.`
          );
          return false;
        }
      }
    },
    [localParticipant, onMediaWarning]
  );

  useEffect(() => {
    if (connectionState !== ConnectionState.Connected) return;
    if (mediaInitializedRef.current) return;
    mediaInitializedRef.current = true;

    (async () => {
      try {
        await fetch(`/api/sessions/${sessionId}/presence`, { method: "POST" });
      } catch {
        // Ignore transient presence sync error
      }

      try {
        await localParticipant.setMicrophoneEnabled(true);
      } catch (micErr) {
        const msg =
          micErr instanceof Error ? micErr.message : "Microphone blocked";
        onMediaWarning(`Microphone warning: ${msg}`);
      }

      await enableCameraWithFallback(
        mode === "rig" ? "environment" : "user"
      );
    })();

    const heartbeatId = window.setInterval(() => {
      fetch(`/api/sessions/${sessionId}/heartbeat`, { method: "POST" }).catch(
        () => {}
      );
    }, 10_000);

    return () => {
      window.clearInterval(heartbeatId);
    };
  }, [
    connectionState,
    enableCameraWithFallback,
    localParticipant,
    mode,
    onMediaWarning,
    sessionId,
  ]);

  const remoteTracks = tracks.filter(
    (t) => isTrackReference(t) && !t.participant.isLocal
  );
  const localTracks = tracks.filter(
    (t) => isTrackReference(t) && t.participant.isLocal
  );

  const primaryTrack = preferLocalPrimary
    ? localTracks[0] ?? remoteTracks[0] ?? null
    : remoteTracks[0] ?? localTracks[0] ?? null;
  const pipTrack = preferLocalPrimary
    ? remoteTracks[0] ?? null
    : remoteTracks.length > 0
      ? localTracks[0] ?? null
      : null;

  async function toggleMic() {
    setToggling(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (err) {
      onMediaWarning(
        err instanceof Error ? err.message : "Could not toggle microphone."
      );
    } finally {
      setToggling(false);
    }
  }

  async function toggleCam() {
    setToggling(true);
    try {
      if (isCameraEnabled) {
        await localParticipant.setCameraEnabled(false);
      } else {
        await enableCameraWithFallback(facingMode);
      }
    } finally {
      setToggling(false);
    }
  }

  async function flipCamera() {
    const nextFacing = facingMode === "environment" ? "user" : "environment";
    setToggling(true);
    try {
      const camPub = localParticipant.getTrackPublication(Track.Source.Camera);
      const track = camPub?.track;
      if (track instanceof LocalVideoTrack) {
        await track.restartTrack({
          facingMode: nextFacing,
          resolution: { width: 640, height: 480 },
        });
        setFacingMode(nextFacing);
        onMediaWarning(null);
      } else {
        await enableCameraWithFallback(nextFacing);
      }
    } catch (err) {
      onMediaWarning(
        err instanceof Error
          ? `Camera switch failed: ${err.message}`
          : "Could not switch camera."
      );
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="surface-panel overflow-hidden">
      {/* Status Header */}
      <div className="px-4 py-2.5 hairline-b bg-[var(--bg-surface-alt)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono-tech text-xs uppercase">
          <span
            className={`h-2 w-2 rounded-full ${
              connectionState === ConnectionState.Connected
                ? "bg-[var(--ink-primary)]"
                : "bg-[var(--accent-red)]"
            }`}
          />
          <span>LIVEKIT // {connectionBadgeLabel(connectionState)}</span>
        </div>
        <span className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
          ROOM: {roomName}
        </span>
      </div>

      {/* Video Stage */}
      <div className="relative bg-black aspect-[4/3] sm:aspect-video w-full flex items-center justify-center">
        <RoomAudioRenderer />

        {primaryTrack && isTrackReference(primaryTrack) ? (
          <VideoTrack
            trackRef={primaryTrack}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="text-center p-6 space-y-2 text-[#F5F5F5]">
            <Video className="h-6 w-6 mx-auto opacity-60" strokeWidth={1.5} />
            <div className="font-mono-tech text-xs uppercase">
              {remoteTracks.length === 0
                ? mode === "expert"
                  ? "Waiting for Rig Technician Camera..."
                  : "Connected — Enable Camera or Use Audio"
                : "Camera Off"}
            </div>
          </div>
        )}

        {/* Picture-in-Picture Secondary View (tap to swap) */}
        {pipTrack && isTrackReference(pipTrack) && (
          <button
            type="button"
            onClick={() => setPreferLocalPrimary((prev) => !prev)}
            title="Tap to swap main camera view"
            className="absolute bottom-3 right-3 w-28 sm:w-36 aspect-video rounded-[3px] overflow-hidden border border-[#3a3a3a] bg-[#0A0A0A] cursor-pointer"
          >
            <VideoTrack
              trackRef={pipTrack}
              className="w-full h-full object-cover"
            />
          </button>
        )}
      </div>

      {/* Controls Bar */}
      <div className="p-3 bg-[var(--bg-surface)] hairline-t flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          className={`grid ${
            mode === "rig" ? "grid-cols-3" : "grid-cols-2"
          } sm:flex sm:flex-wrap items-center gap-2`}
        >
          <button
            type="button"
            disabled={toggling}
            onClick={toggleMic}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
          >
            {isMicrophoneEnabled ? (
              <>
                <Mic className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span>Mic</span>
              </>
            ) : (
              <>
                <MicOff className="h-3.5 w-3.5 shrink-0 text-[var(--accent-red)]" strokeWidth={1.5} />
                <span>Muted</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={toggling}
            onClick={toggleCam}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
          >
            {isCameraEnabled ? (
              <>
                <Camera className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span>Cam</span>
              </>
            ) : (
              <>
                <CameraOff className="h-3.5 w-3.5 shrink-0 text-[var(--accent-red)]" strokeWidth={1.5} />
                <span>{cameraFailed ? "Retry" : "Cam Off"}</span>
              </>
            )}
          </button>

          {mode === "rig" && (
            <button
              type="button"
              disabled={toggling}
              onClick={flipCamera}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase hover:border-[var(--border-strong)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>{facingMode === "environment" ? "Rear" : "Front"}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onLeaveRoom && (
            <button
              type="button"
              onClick={onLeaveRoom}
              className="flex-1 sm:flex-none px-3 py-2.5 sm:py-2 rounded-full border border-[var(--border-hairline)] text-xs font-mono-tech uppercase text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              Minimize
            </button>
          )}
          {onEndSession && (
            <button
              type="button"
              onClick={onEndSession}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-full bg-[var(--accent-red)] text-white text-xs font-mono-tech uppercase font-medium hover:opacity-90 cursor-pointer"
            >
              <PhoneOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              <span>End Call</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function LiveKitRoomPanel({
  sessionId,
  mode,
  onLeaveRoom,
  onEndSession,
}: LiveKitRoomPanelProps) {
  const [connInfo, setConnInfo] = useState<{
    serverUrl: string;
    token: string;
    roomName: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [localPreviewActive, setLocalPreviewActive] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const fetchToken = useCallback(async () => {
    setLoading(true);
    setErrorCode(null);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/livekit-token`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorCode(json?.error?.code ?? "TOKEN_ERROR");
        setErrorMessage(
          json?.error?.message ?? "Unable to obtain LiveKit room token."
        );
        return;
      }
      setConnInfo({
        serverUrl: json.data.serverUrl,
        token: json.data.token,
        roomName: json.data.roomName,
      });
    } catch {
      setErrorCode("NETWORK_ERROR");
      setErrorMessage("Network error while requesting LiveKit token.");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    fetchToken();
  }, [fetchToken]);

  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function startLocalHardwareCheck() {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError(
        "Camera access requires HTTPS (on mobile) or localhost. Open via an HTTPS tunnel for phone testing."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode === "rig" ? "environment" : "user" },
        audio: false,
      });
      localStreamRef.current = stream;
      setLocalPreviewActive(true);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        await localVideoRef.current.play();
      }
    } catch {
      setMediaError(
        "Camera permission denied or no camera device detected in this browser."
      );
    }
  }

  function stopLocalHardwareCheck() {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalPreviewActive(false);
  }

  if (loading) {
    return (
      <div className="surface-panel p-6 text-center font-mono-tech text-xs uppercase text-[var(--ink-secondary)]">
        Provisioning LiveKit WebRTC Room...
      </div>
    );
  }

  if (errorCode === "LIVEKIT_NOT_CONFIGURED") {
    return (
      <div className="surface-panel p-5 space-y-4">
        <div className="flex items-center justify-between hairline-b pb-3">
          <span className="font-mono-tech text-xs uppercase text-[var(--accent-red)]">
            LIVEKIT CLOUD NOT CONFIGURED
          </span>
          <span className="font-dot text-xs text-[var(--ink-secondary)]">
            REAL WEBRTC READY
          </span>
        </div>

        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
          The session workflow is live, and LiveKit room provisioning is waiting
          for your LiveKit Cloud keys in{" "}
          <code className="font-mono-tech text-[var(--ink-primary)]">
            .env.local
          </code>
          :
        </p>

        <pre className="p-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] font-mono-tech text-[11px] overflow-x-auto">
{`LIVEKIT_URL=wss://your-project.livekit.cloud
NEXT_PUBLIC_LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...`}
        </pre>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchToken}
            className="px-4 py-2 rounded-full border border-[var(--border-strong)] text-xs font-mono-tech uppercase cursor-pointer"
          >
            Retry LiveKit Connection
          </button>

          {!localPreviewActive ? (
            <button
              type="button"
              onClick={startLocalHardwareCheck}
              className="px-4 py-2 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-mono-tech uppercase cursor-pointer"
            >
              Test Local Camera Hardware
            </button>
          ) : (
            <button
              type="button"
              onClick={stopLocalHardwareCheck}
              className="px-4 py-2 rounded-full border border-[var(--accent-red)] text-xs font-mono-tech uppercase text-[var(--accent-red)] cursor-pointer"
            >
              Stop Hardware Check
            </button>
          )}

          {onEndSession && (
            <button
              type="button"
              onClick={onEndSession}
              className="px-4 py-2 rounded-full bg-[var(--accent-red)] text-white text-xs font-mono-tech uppercase cursor-pointer"
            >
              End Session
            </button>
          )}
        </div>

        {mediaError && (
          <div className="text-xs font-mono-tech text-[var(--accent-red)]">
            {mediaError}
          </div>
        )}

        {localPreviewActive && (
          <div className="space-y-2">
            <div className="font-mono-tech text-[10px] uppercase text-[var(--ink-secondary)]">
              LOCAL HARDWARE SELF-CHECK ONLY (NOT STREAMING TO REMOTE PARTY)
            </div>
            <video
              ref={localVideoRef}
              playsInline
              muted
              className="w-full max-h-64 object-cover rounded-[3px] border border-[var(--border-strong)] bg-black"
            />
          </div>
        )}
      </div>
    );
  }

  if (errorMessage || !connInfo) {
    return (
      <div className="surface-panel p-5 space-y-3 border-[var(--accent-red)]">
        <div className="font-mono-tech text-xs uppercase text-[var(--accent-red)]">
          {errorCode ?? "LIVEKIT_ERROR"}
        </div>
        <p className="text-xs text-[var(--ink-secondary)]">{errorMessage}</p>
        <button
          type="button"
          onClick={fetchToken}
          className="px-4 py-2 rounded-full border border-[var(--border-strong)] text-xs font-mono-tech uppercase cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mediaError && (
        <div
          role="alert"
          className="surface-panel p-3 border-[var(--accent-red)] text-xs font-mono-tech text-[var(--accent-red)]"
        >
          {mediaError}
        </div>
      )}

      <LiveKitRoom
        serverUrl={connInfo.serverUrl}
        token={connInfo.token}
        connect={true}
        video={false}
        audio={false}
        onError={(err) => {
          setMediaError(`WebRTC connection error: ${err.message}`);
        }}
        onDisconnected={() => {
          onLeaveRoom?.();
        }}
      >
        <LiveKitStage
          sessionId={sessionId}
          mode={mode}
          roomName={connInfo.roomName}
          onLeaveRoom={onLeaveRoom}
          onEndSession={onEndSession}
          onMediaWarning={setMediaError}
        />
      </LiveKitRoom>
    </div>
  );
}
