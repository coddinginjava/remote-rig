import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  advanceCustomerTestClock,
  getTestClockStatus,
  isTestClockFeatureEnabled,
  StripeServiceError,
} from "@/lib/stripe/server";

const AdvanceSchema = z
  .object({
    days: z.number().int().min(1).max(365).optional().default(31),
  })
  .optional()
  .default({ days: 31 });

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const status = await getTestClockStatus(ctx.customer);
    return apiOk(status);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to read Test Clock status.", 500);
  }
}

export async function POST(req: Request) {
  try {
    if (!isTestClockFeatureEnabled()) {
      return apiError(
        "TEST_CLOCK_DISABLED",
        "Stripe Test Clock simulation is disabled in production.",
        403
      );
    }
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);

    const body = await req.json().catch(() => ({}));
    const parsed = AdvanceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("VALIDATION_ERROR", "Invalid advance days parameter.", 400);
    }

    const result = await advanceCustomerTestClock({
      customer: ctx.customer,
      actorEmail: ctx.email || ctx.user.email,
      days: parsed.data.days,
    });

    return apiOk(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    const msg = err instanceof Error ? err.message : "Failed to advance Stripe Test Clock.";
    return apiError("TEST_CLOCK_ERROR", msg, 500);
  }
}
