import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  createBillingPortalSession,
  resolveAppOrigin,
  StripeServiceError,
} from "@/lib/stripe/server";

export async function POST(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);

    const returnUrl = `${resolveAppOrigin(req)}/billing?portal=return`;
    const { portalUrl } = await createBillingPortalSession({
      customer: ctx.customer,
      actorEmail: ctx.email || ctx.user.email,
      returnUrl,
    });

    return apiOk({ portalUrl });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : "Failed to open Billing Portal.";
    return apiError("STRIPE_PORTAL_ERROR", msg, 500);
  }
}
