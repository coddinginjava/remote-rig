import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { CreateCreditsCheckoutInputSchema } from "@/lib/domain/contracts";
import { getDeviceWithRigForCustomer } from "@/lib/repositories/rigs";
import {
  createCreditsCheckoutSession,
  resolveAppOrigin,
  StripeServiceError,
} from "@/lib/stripe/server";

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

    const parsed = CreateCreditsCheckoutInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Valid deviceId and at least one credit pack item are required.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const match = await getDeviceWithRigForCustomer(
      ctx.customerId,
      parsed.data.deviceId
    );
    if (!match || match.device.pairingStatus !== "paired") {
      return apiError(
        "DEVICE_NOT_FOUND",
        "Paired device not found for this organization.",
        404
      );
    }
    if (!match.device.planTier) {
      return apiError(
        "PLAN_REQUIRED",
        "A monthly plan is required before purchasing extra credit packs for a new device.",
        400
      );
    }

    const { checkoutUrl, sessionId } = await createCreditsCheckoutSession({
      customer: ctx.customer,
      actorEmail: ctx.email || ctx.user.email,
      deviceId: match.device.deviceId,
      rigName: match.rig.rigName,
      cameraAngle: match.device.cameraAngle,
      items: parsed.data.items,
      topupRequestId: parsed.data.topupRequestId,
      billingAddress: parsed.data.billingAddress,
      origin: resolveAppOrigin(req),
    });

    return apiOk({ checkoutUrl, sessionId });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : "Failed to start Stripe Checkout.";
    return apiError("STRIPE_CHECKOUT_ERROR", msg, 500);
  }
}
