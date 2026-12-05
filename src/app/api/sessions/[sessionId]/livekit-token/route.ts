import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  LiveKitAuthError,
  mintLiveKitParticipantToken,
} from "@/lib/livekit/server";
import {
  getSessionForActor,
  markSessionConnecting,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth();
    const { sessionId } = await params;

    const session = await getSessionForActor(ctx, sessionId);
    if (!session) {
      return apiError("SESSION_NOT_FOUND", "Session not found.", 404);
    }

    const tokenPayload = await mintLiveKitParticipantToken({ session, ctx });
    const updatedSession =
      session.status === "Accepted"
        ? await markSessionConnecting(ctx, sessionId)
        : session;

    return apiOk({
      ...tokenPayload,
      session: updatedSession,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof LiveKitAuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError(
      "INTERNAL_ERROR",
      "Failed to provision LiveKit participant token.",
      500
    );
  }
}
