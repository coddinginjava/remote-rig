import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  getSessionCostEstimate,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth();
    const { sessionId } = await params;
    const costData = await getSessionCostEstimate(ctx, sessionId);
    return apiOk(costData);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to calculate session cost.", 500);
  }
}
