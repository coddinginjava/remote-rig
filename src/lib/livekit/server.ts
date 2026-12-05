import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { type AuthContext } from "@/lib/auth/server";
import { ROLE_LABELS, type SessionRecord } from "@/lib/domain/contracts";
import { isLiveKitConfigured, requireLiveKitEnv } from "@/lib/env";

export class LiveKitAuthError extends Error {
  constructor(
    public readonly code:
      | "LIVEKIT_NOT_CONFIGURED"
      | "LIVEKIT_CREDENTIALS_INVALID"
      | "LIVEKIT_UNREACHABLE"
      | "SESSION_NOT_JOINABLE"
      | "FORBIDDEN",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "LiveKitAuthError";
  }
}

function toHttpUrl(wsUrl: string): string {
  if (wsUrl.startsWith("wss://")) return `https://${wsUrl.slice(6)}`;
  if (wsUrl.startsWith("ws://")) return `http://${wsUrl.slice(5)}`;
  return wsUrl;
}

export async function ensureLiveKitRoom(
  roomName: string,
  metadata: Record<string, string>
): Promise<boolean> {
  if (!isLiveKitConfigured()) {
    return false;
  }
  const cfg = requireLiveKitEnv();
  const client = new RoomServiceClient(
    toHttpUrl(cfg.wsUrl),
    cfg.apiKey,
    cfg.apiSecret
  );
  await client.createRoom({
    name: roomName,
    emptyTimeout: 300,
    departureTimeout: 120,
    maxParticipants: 6,
    metadata: JSON.stringify(metadata),
  });
  return true;
}

export function canActorJoinSessionRoom(
  session: SessionRecord,
  ctx: AuthContext
): boolean {
  if (ctx.role === "platform_admin") return true;
  if (ctx.role === "remote_expert") {
    return session.expertId === ctx.uid;
  }
  return session.customerId === ctx.customerId;
}

export async function mintLiveKitParticipantToken(params: {
  session: SessionRecord;
  ctx: AuthContext;
}): Promise<{ serverUrl: string; token: string; roomName: string }> {
  const { session, ctx } = params;

  if (!isLiveKitConfigured()) {
    throw new LiveKitAuthError(
      "LIVEKIT_NOT_CONFIGURED",
      "LiveKit Cloud is not configured. Add LIVEKIT_URL, NEXT_PUBLIC_LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in .env.local.",
      503
    );
  }

  if (!canActorJoinSessionRoom(session, ctx)) {
    throw new LiveKitAuthError(
      "FORBIDDEN",
      "You are not an authorized participant for this session room.",
      403
    );
  }

  const joinableStatuses = new Set(["Accepted", "Connecting", "Active", "Paused", "Reconnecting"]);
  if (!joinableStatuses.has(session.status) || !session.livekitRoomName) {
    throw new LiveKitAuthError(
      "SESSION_NOT_JOINABLE",
      `Session cannot be joined in state '${session.status}'.`,
      409
    );
  }

  const cfg = requireLiveKitEnv();
  try {
    await ensureLiveKitRoom(session.livekitRoomName, {
      sessionId: session.sessionId,
      customerId: session.customerId,
      rigId: session.rigId,
    });
  } catch (err) {
    const status =
      typeof err === "object" && err !== null && "status" in err
        ? Number((err as { status: unknown }).status)
        : 0;
    const msg = err instanceof Error ? err.message : "LiveKit API error";
    if (status === 401 || status === 403 || msg.toLowerCase().includes("invalid token")) {
      throw new LiveKitAuthError(
        "LIVEKIT_CREDENTIALS_INVALID",
        `LiveKit Cloud rejected LIVEKIT_API_KEY / LIVEKIT_API_SECRET (${msg}). Verify LIVEKIT_URL and regenerate API keys in your LiveKit Cloud dashboard, then restart the dev server.`,
        502
      );
    }
    throw new LiveKitAuthError(
      "LIVEKIT_UNREACHABLE",
      `Unable to create LiveKit room on ${cfg.publicWsUrl} (${msg}).`,
      502
    );
  }

  const token = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: `${ctx.role}:${ctx.uid}`,
    name: `${ctx.user.name} (${ROLE_LABELS[ctx.role]})`,
    ttl: "15m",
    metadata: JSON.stringify({
      role: ctx.role,
      customerId: ctx.customerId,
      sessionId: session.sessionId,
    }),
  });

  token.addGrant({
    roomJoin: true,
    room: session.livekitRoomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  return {
    serverUrl: cfg.publicWsUrl,
    token: await token.toJwt(),
    roomName: session.livekitRoomName,
  };
}
