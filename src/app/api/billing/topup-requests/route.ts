import { apiError, apiOk } from "@/lib/api/response";
import { canActorAccessRig } from "@/lib/auth/rig-scope";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { CreateHourTopupRequestSchema } from "@/lib/domain/contracts";
import {
  BillingLedgerError,
  createHourTopupRequest,
  listHourTopupRequests,
} from "@/lib/repositories/billing-ledger";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "platform_admin",
    ]);
    const requests = (await listHourTopupRequests(ctx.customerId)).filter((r) =>
      canActorAccessRig(ctx, r.rigId)
    );
    return apiOk({ requests });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to list top-up requests.", 500);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireApiAuth([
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

    const parsed = CreateHourTopupRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid hour top-up request payload.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const requestRecord = await createHourTopupRequest(ctx, parsed.data);
    return apiOk({ request: requestRecord }, 201);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof BillingLedgerError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to submit hour request.", 500);
  }
}
