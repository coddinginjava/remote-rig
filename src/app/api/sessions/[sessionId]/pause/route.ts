import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  pauseActiveSession,
  resumePausedSession,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

const PauseActionSchema = z.object({
  action: z.enum(["pause", "resume"]).default("pause"),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth();
    const { sessionId } = await params;

    let action: "pause" | "resume" = "pause";
    try {
      const body = await req.json();
      const parsed = PauseActionSchema.safeParse(body);
      if (parsed.success) action = parsed.data.action;
    } catch {
      // Default to pause
    }

    const session =
      action === "resume"
        ? await resumePausedSession(ctx, sessionId)
        : await pauseActiveSession(ctx, sessionId);

    return apiOk({ session });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to update pause state.", 500);
  }
}
