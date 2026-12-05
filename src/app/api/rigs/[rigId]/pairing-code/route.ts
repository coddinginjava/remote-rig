import QRCode from "qrcode";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import { getPublicEnv, getServerEnv } from "@/lib/env";
import { createPairingToken, PairingError } from "@/lib/repositories/rigs";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ rigId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { rigId } = await params;
    const serverEnv = getServerEnv();
    const publicEnv = getPublicEnv();

    const { rawToken, expiresAt } = await createPairingToken({
      customerId: ctx.customerId,
      rigId,
      actorUserId: ctx.uid,
      ttlSeconds: serverEnv.QR_PAIRING_TTL_SECONDS,
    });

    const forwardedHost = req.headers.get("x-forwarded-host");
    const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
    const baseOrigin = forwardedHost
      ? `${forwardedProto}://${forwardedHost}`
      : publicEnv.NEXT_PUBLIC_APP_URL;

    const pairingUrl = `${baseOrigin}/rig?code=${encodeURIComponent(rawToken)}`;
    const qrSvg = await QRCode.toString(pairingUrl, {
      type: "svg",
      margin: 1,
      color: {
        dark: "#0A0A0A",
        light: "#FFFFFF",
      },
    });

    return apiOk({
      rigId,
      pairingCode: rawToken,
      pairingUrl,
      qrSvg,
      expiresAt,
      ttlSeconds: serverEnv.QR_PAIRING_TTL_SECONDS,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof PairingError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to generate QR pairing code.", 500);
  }
}
