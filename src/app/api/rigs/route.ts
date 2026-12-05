import { apiError, apiOk } from "@/lib/api/response";
import { filterRigsForActor } from "@/lib/auth/rig-scope";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { CreateRigInputSchema } from "@/lib/domain/contracts";
import { createRig, listRigsForCustomer } from "@/lib/repositories/rigs";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "technician",
      "platform_admin",
    ]);
    const rigs = filterRigsForActor(
      ctx,
      await listRigsForCustomer(ctx.customerId)
    );
    return apiOk({ rigs });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load rigs.", 500);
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

    const parsed = CreateRigInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid rig details.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const rig = await createRig({
      customerId: ctx.customerId,
      rigName: parsed.data.rigName,
      location: parsed.data.location,
    });

    return apiOk(
      {
        rig,
        devices: [],
        activePairingExpiresAt: null,
      },
      201
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to create rig.", 500);
  }
}
