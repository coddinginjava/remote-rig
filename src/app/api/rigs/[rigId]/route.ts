import { apiError, apiOk } from "@/lib/api/response";
import { canActorAccessRig } from "@/lib/auth/rig-scope";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { UpdateRigInputSchema } from "@/lib/domain/contracts";
import {
  getRigDetailForCustomer,
  updateRig,
} from "@/lib/repositories/rigs";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ rigId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "technician",
      "platform_admin",
    ]);
    const { rigId } = await params;
    if (!canActorAccessRig(ctx, rigId)) {
      return apiError(
        "FORBIDDEN",
        "Rig supervisor is scoped to their assigned rig only.",
        403
      );
    }
    const detail = await getRigDetailForCustomer(ctx.customerId, rigId);
    if (!detail) {
      return apiError("RIG_NOT_FOUND", "Rig not found for this tenant.", 404);
    }
    return apiOk(detail);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load rig detail.", 500);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ rigId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { rigId } = await params;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = UpdateRigInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid rig update payload.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const updated = await updateRig({
      customerId: ctx.customerId,
      rigId,
      rigName: parsed.data.rigName,
      location: parsed.data.location,
      status: parsed.data.status,
    });

    if (!updated) {
      return apiError("RIG_NOT_FOUND", "Rig not found for this tenant.", 404);
    }

    return apiOk({ rig: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to update rig.", 500);
  }
}
