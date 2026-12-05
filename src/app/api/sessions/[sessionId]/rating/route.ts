import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { RateSessionInputSchema } from "@/lib/domain/contracts";
import {
  rateCompletedSession,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "technician",
      "rig_supervisor",
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { sessionId } = await params;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = RateSessionInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Rating must be between 1 and 5 stars.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const session = await rateCompletedSession(ctx, sessionId, parsed.data);
    return apiOk({ session });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to save expert rating.", 500);
  }
}
