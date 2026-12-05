import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  BillingLedgerError,
  reviewHourTopupRequest,
} from "@/lib/repositories/billing-ledger";

const ReviewSchema = z.object({
  action: z.enum(["approve", "reject"]),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ requestId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { requestId } = await params;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = ReviewSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("VALIDATION_ERROR", "Action must be approve or reject.", 400);
    }

    const updated = await reviewHourTopupRequest(
      ctx,
      requestId,
      parsed.data.action
    );
    return apiOk({ request: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof BillingLedgerError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to review top-up request.", 500);
  }
}
