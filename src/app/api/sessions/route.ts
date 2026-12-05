import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { CreateSessionInputSchema } from "@/lib/domain/contracts";
import {
  createSessionRequest,
  listSessionsForActor,
  SessionWorkflowError,
} from "@/lib/repositories/sessions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth();
    const sessions = await listSessionsForActor(ctx);
    return apiOk({ sessions });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load sessions.", 500);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "technician",
      "rig_supervisor",
      "customer_billing_admin",
      "platform_admin",
    ]);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = CreateSessionInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid session request payload.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const session = await createSessionRequest(ctx, parsed.data);
    return apiOk({ session }, 201);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof SessionWorkflowError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to request session.", 500);
  }
}
