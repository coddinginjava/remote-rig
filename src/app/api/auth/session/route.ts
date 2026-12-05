import { cookies } from "next/headers";
import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import {
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/server";
import {
  createDevSessionToken,
  DEV_SESSION_COOKIE_NAME,
  devAuthenticateEmailPassword,
  devGetUserById,
  isLocalDevAdapterActive,
  withDevRead,
} from "@/lib/dev/local-store";
import { getAdminAuth, isFirebaseAdminReady } from "@/lib/firebase/admin";
import { getUserById } from "@/lib/repositories/users";

const SessionPayloadSchema = z.union([
  z.object({
    idToken: z.string().min(20),
  }),
  z.object({
    mode: z.literal("dev-signin"),
    email: z.string().email(),
    password: z.string().min(1),
  }),
  z.object({
    mode: z.literal("dev-quick"),
    userId: z.string().min(3),
  }),
]);

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = SessionPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError("INVALID_INPUT", "Invalid authentication request.", 400);
  }

  // Local Dev Adapter path (only when explicitly enabled in development and Firebase Admin is unconfigured)
  if ("mode" in parsed.data) {
    if (!isLocalDevAdapterActive()) {
      return apiError(
        "DEV_ADAPTER_DISABLED",
        "Local dev adapter is disabled because production mode or Firebase Admin is active.",
        403
      );
    }

    const payload = parsed.data;
    const user =
      payload.mode === "dev-quick"
        ? await withDevRead(() => devGetUserById(payload.userId))
        : await withDevRead(() =>
            devAuthenticateEmailPassword(payload.email, payload.password)
          );

    if (!user) {
      return apiError(
        "INVALID_CREDENTIALS",
        "Invalid email, password, or local dev account.",
        401
      );
    }

    const devToken = createDevSessionToken(user.userId);
    const cookieStore = await cookies();
    cookieStore.set(DEV_SESSION_COOKIE_NAME, devToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_COOKIE_MAX_AGE_MS / 1000),
    });

    return apiOk({
      uid: user.userId,
      provisioned: true,
      role: user.role,
    });
  }

  if (!isFirebaseAdminReady()) {
    return apiError(
      "FIREBASE_NOT_CONFIGURED",
      "Firebase Admin SDK is not configured in .env.local.",
      503
    );
  }

  try {
    const adminAuth = getAdminAuth();
    const decoded = await adminAuth.verifyIdToken(parsed.data.idToken, true);
    const sessionCookie = await adminAuth.createSessionCookie(
      parsed.data.idToken,
      { expiresIn: SESSION_COOKIE_MAX_AGE_MS }
    );

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_COOKIE_MAX_AGE_MS / 1000),
    });

    const userProfile = await getUserById(decoded.uid);

    return apiOk({
      uid: decoded.uid,
      provisioned: Boolean(userProfile),
      role: userProfile?.role ?? null,
    });
  } catch {
    return apiError(
      "INVALID_TOKEN",
      "Could not verify Firebase ID token.",
      401
    );
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(DEV_SESSION_COOKIE_NAME);
  return apiOk({ signedOut: true });
}
