import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { ensureLiveKitRoom } from "@/lib/livekit/server";
import {
  acceptSessionAtomically,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth(["remote_expert", "platform_admin"]);
    const { sessionId } = await params;
    const session = await acceptSessionAtomically(ctx, sessionId);

    let roomProvisioned = false;
    if (session.livekitRoomName) {
      try {
        roomProvisioned = await ensureLiveKitRoom(session.livekitRoomName, {
          sessionId: session.sessionId,
          customerId: session.customerId,
          rigId: session.rigId,
        });
      } catch {
        // Room will also be ensured when participant requests token
        roomProvisioned = false;
      }
    }

    return apiOk({ session, roomProvisioned });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to accept session.", 500);
  }
}
