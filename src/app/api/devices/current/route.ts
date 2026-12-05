import { cookies } from "next/headers";
import { z } from "zod";
import { PAIRED_DEVICE_COOKIE } from "@/lib/api/devices-cookie";
import { apiError, apiOk } from "@/lib/api/response";
import { canActorAccessDevice } from "@/lib/auth/rig-scope";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { getDeviceHoursSummary } from "@/lib/repositories/billing-ledger";
import { getDeviceWithRigForCustomer } from "@/lib/repositories/rigs";

export const dynamic = "force-dynamic";

const SelectDeviceSchema = z.object({
  deviceId: z.string().trim().min(3),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "technician",
      "rig_supervisor",
      "customer_billing_admin",
      "platform_admin",
    ]);

    const url = new URL(req.url);
    const queryDeviceId = url.searchParams.get("deviceId");
    const cookieStore = await cookies();
    const cookieDeviceId = cookieStore.get(PAIRED_DEVICE_COOKIE)?.value;
    const deviceId = queryDeviceId || cookieDeviceId;

    if (!deviceId) {
      return apiOk({
        paired: false,
        device: null,
        rig: null,
        siblingDevices: [],
        totalMinutesRemaining: 0,
      });
    }

    const match = await getDeviceWithRigForCustomer(ctx.customerId, deviceId);
    if (
      !match ||
      match.device.pairingStatus !== "paired" ||
      match.rig.status !== "paired" ||
      !canActorAccessDevice(ctx, match.device)
    ) {
      if (cookieDeviceId && cookieDeviceId === deviceId) {
        cookieStore.delete(PAIRED_DEVICE_COOKIE);
      }
      return apiOk({
        paired: false,
        device: null,
        rig: null,
        siblingDevices: [],
        totalMinutesRemaining: 0,
      });
    }

    const hoursSummary = await getDeviceHoursSummary(
      ctx.customerId,
      match.device.deviceId
    );

    return apiOk({
      paired: true,
      device: match.device,
      rig: match.rig,
      siblingDevices: match.siblingDevices,
      totalMinutesRemaining: hoursSummary.totalMinutesRemaining,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to check paired device.", 500);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireApiAuth([
      "technician",
      "rig_supervisor",
      "customer_billing_admin",
      "platform_admin",
    ]);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }

    const parsed = SelectDeviceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("VALIDATION_ERROR", "Valid deviceId is required.", 400);
    }

    const match = await getDeviceWithRigForCustomer(
      ctx.customerId,
      parsed.data.deviceId
    );
    if (
      !match ||
      match.device.pairingStatus !== "paired" ||
      match.rig.status !== "paired" ||
      !canActorAccessDevice(ctx, match.device)
    ) {
      return apiError(
        "DEVICE_NOT_FOUND",
        "Paired device not found for this organization.",
        404
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(PAIRED_DEVICE_COOKIE, match.device.deviceId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    const hoursSummary = await getDeviceHoursSummary(
      ctx.customerId,
      match.device.deviceId
    );

    return apiOk({
      paired: true,
      device: match.device,
      rig: match.rig,
      siblingDevices: match.siblingDevices,
      totalMinutesRemaining: hoursSummary.totalMinutesRemaining,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to bind paired device.", 500);
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(PAIRED_DEVICE_COOKIE);
  return apiOk({ cleared: true });
}
