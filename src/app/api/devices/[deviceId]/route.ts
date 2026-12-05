import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { getServerEnv } from "@/lib/env";
import { revokeDeviceFromRig } from "@/lib/repositories/rigs";
import { getStripeClient } from "@/lib/stripe/server";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ deviceId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { deviceId } = await params;

    const result = await revokeDeviceFromRig({
      customerId: ctx.customerId,
      deviceId,
    });

    if (!result) {
      return apiError(
        "DEVICE_NOT_FOUND",
        "Paired device not found for this tenant.",
        404
      );
    }

    if (
      result.device.stripeSubscriptionId &&
      getServerEnv().STRIPE_SECRET_KEY.trim().startsWith("sk_test_")
    ) {
      await getStripeClient()
        .subscriptions.cancel(result.device.stripeSubscriptionId)
        .catch(() => {});
    }

    return apiOk(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to revoke paired device.", 500);
  }
}
