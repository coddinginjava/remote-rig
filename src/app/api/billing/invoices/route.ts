import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  listStripeInvoicesForCustomer,
  StripeServiceError,
} from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);

    const invoices = await listStripeInvoicesForCustomer(
      ctx.customer.stripeCustomerId,
      ctx.customerId
    );
    return apiOk({ invoices });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load Stripe invoices.", 500);
  }
}
