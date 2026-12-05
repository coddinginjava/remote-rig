import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  BillingAddressInputSchema,
  COUNTRY_TAX_CATALOG,
  resolveCountryTaxRule,
} from "@/lib/domain/contracts";
import {
  ensureStripeCustomerForTenant,
  getStripeIntegrationState,
  StripeServiceError,
  syncCustomerTaxIdsFromStripe,
} from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "platform_admin",
    ]);

    const url = new URL(req.url);
    const shouldSyncTax = url.searchParams.get("refresh") === "1";
    const taxIdInfo = shouldSyncTax
      ? await syncCustomerTaxIdsFromStripe(ctx.customer)
      : {
          taxIdType: ctx.customer.taxIdType ?? null,
          taxIdValue: ctx.customer.taxIdValue ?? null,
        };

    const stripeState = getStripeIntegrationState();
    const countryRule = resolveCountryTaxRule(
      ctx.customer.billingAddress?.country || ctx.customer.country
    );

    return apiOk({
      stripeCustomerId: ctx.customer.stripeCustomerId,
      stripeTestClockId: ctx.customer.stripeTestClockId ?? null,
      taxIdType: taxIdInfo.taxIdType,
      taxIdValue: taxIdInfo.taxIdValue,
      billingAddress: ctx.customer.billingAddress ?? null,
      taxRule: countryRule,
      taxCatalog: COUNTRY_TAX_CATALOG,
      stripeState,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load billing profile.", 500);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = BillingAddressInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Complete billing address (name, street line1, city, postalCode, 2-letter country) is required.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const { stripeCustomerId, billingAddress } = await ensureStripeCustomerForTenant({
      customer: ctx.customer,
      email: ctx.email || ctx.user.email,
      billingAddress: parsed.data,
    });

    const taxRule = resolveCountryTaxRule(
      billingAddress?.country || parsed.data.country
    );

    return apiOk({
      stripeCustomerId,
      billingAddress,
      taxRule,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : "Failed to save billing address.";
    return apiError("STRIPE_CUSTOMER_ERROR", msg, 500);
  }
}
