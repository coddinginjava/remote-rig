import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { FlagEmergencyInputSchema } from "@/lib/domain/contracts";
import {
  flagSessionEmergency,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const ctx = await requireApiAuth();
    const { sessionId } = await params;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = FlagEmergencyInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Emergency reason (min 3 chars) is required.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const result = await flagSessionEmergency(ctx, sessionId, parsed.data.reason);
    return apiOk(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to flag emergency.", 500);
  }
}
