import { cookies } from "next/headers";
import { PAIRED_DEVICE_COOKIE } from "@/lib/api/devices-cookie";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { PairDeviceInputSchema } from "@/lib/domain/contracts";
import { pairDeviceWithToken, PairingError } from "@/lib/repositories/rigs";

function extractTokenFromInput(input: string): string {
  const trimmed = input.trim();
  if (trimmed.includes("code=")) {
    try {
      const url = new URL(trimmed);
      const codeParam = url.searchParams.get("code");
      if (codeParam) return codeParam.trim();
    } catch {
      const match = trimmed.match(/code=([^&\s]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  }
  return trimmed;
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

    const parsed = PairDeviceInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Valid pairing code is required.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    const rawToken = extractTokenFromInput(parsed.data.pairingCode);
    const result = await pairDeviceWithToken({
      rawToken,
      actorCustomerId: ctx.customerId,
      actorUserId: ctx.uid,
      deviceType: parsed.data.deviceType,
      deviceLabel: parsed.data.deviceLabel,
      cameraAngle: parsed.data.cameraAngle,
    });

    const cookieStore = await cookies();
    cookieStore.set(PAIRED_DEVICE_COOKIE, result.device.deviceId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return apiOk(result, 201);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof PairingError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to pair device.", 500);
  }
}
