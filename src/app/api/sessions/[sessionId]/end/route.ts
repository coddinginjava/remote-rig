import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  endSessionPreBilling,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";
import { reportSessionOverageToStripeMeters } from "@/lib/stripe/server";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth();
    const { sessionId } = await params;
    const session = await endSessionPreBilling(ctx, sessionId);
    if (session.overageMinutes > 0) {
      await reportSessionOverageToStripeMeters(session).catch(() => {});
    }
    return apiOk({ session });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to end session.", 500);
  }
}
