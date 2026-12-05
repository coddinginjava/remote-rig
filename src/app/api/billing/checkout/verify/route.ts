import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  StripeServiceError,
  verifyAndFulfillCheckoutSessionId,
} from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);

    const url = new URL(req.url);
    const sessionId = url.searchParams.get("session_id")?.trim();
    if (!sessionId) {
      return apiError("VALIDATION_ERROR", "session_id query parameter is required.", 400);
    }

    const fulfilled = await verifyAndFulfillCheckoutSessionId({
      sessionId,
      expectedCustomerId: ctx.customerId,
    });

    return apiOk({
      fulfilled: true,
      ...fulfilled,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : "Checkout verification failed.";
    return apiError("CHECKOUT_VERIFY_ERROR", msg, 500);
  }
}
