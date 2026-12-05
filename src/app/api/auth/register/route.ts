import { cookies, headers } from "next/headers";
import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import {
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/server";
import {
  createDevSessionToken,
  DEV_SESSION_COOKIE_NAME,
  devRegisterCustomerAndAdmin,
  isLocalDevAdapterActive,
  withDevWrite,
} from "@/lib/dev/local-store";
import { RegisterAccountInputSchema } from "@/lib/domain/contracts";
import { getAdminAuth, isFirebaseAdminReady } from "@/lib/firebase/admin";
import { registerCustomerAndAdmin } from "@/lib/repositories/users";

const DevRegisterSchema = RegisterAccountInputSchema.extend({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (isLocalDevAdapterActive()) {
    const parsed = DevRegisterSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid registration details.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    try {
      const result = await withDevWrite(() =>
        devRegisterCustomerAndAdmin(parsed.data)
      );
      const devToken = createDevSessionToken(result.user.userId);
      const cookieStore = await cookies();
      cookieStore.set(DEV_SESSION_COOKIE_NAME, devToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: Math.floor(SESSION_COOKIE_MAX_AGE_MS / 1000),
      });
      return apiOk(result, 201);
    } catch (err) {
      if (err instanceof Error && err.message === "EMAIL_EXISTS") {
        return apiError(
          "EMAIL_EXISTS",
          "A local dev user with this email already exists.",
          409
        );
      }
      return apiError(
        "REGISTRATION_FAILED",
        "Failed to register local dev organization.",
        500
      );
    }
  }

  if (!isFirebaseAdminReady()) {
    return apiError(
      "FIREBASE_NOT_CONFIGURED",
      "Firebase Admin SDK is not configured in .env.local.",
      503
    );
  }

  const headerStore = await headers();
  const authHeader = headerStore.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return apiError(
      "UNAUTHENTICATED",
      "Authorization Bearer Firebase ID token is required.",
      401
    );
  }
  const idToken = authHeader.slice("Bearer ".length).trim();

  const parsed = RegisterAccountInputSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid registration details.",
      400,
      parsed.error.flatten().fieldErrors
    );
  }

  try {
    const adminAuth = getAdminAuth();
    const decoded = await adminAuth.verifyIdToken(idToken, true);
    const email = decoded.email;
    if (!email) {
      return apiError(
        "EMAIL_REQUIRED",
        "Authenticated Firebase user must have an email address.",
        400
      );
    }

    const result = await registerCustomerAndAdmin({
      userId: decoded.uid,
      email,
      name: parsed.data.name,
      companyName: parsed.data.companyName,
      country: parsed.data.country,
    });

    const sessionCookie = await adminAuth.createSessionCookie(idToken, {
      expiresIn: SESSION_COOKIE_MAX_AGE_MS,
    });
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_COOKIE_MAX_AGE_MS / 1000),
    });

    return apiOk(result, 201);
  } catch (err) {
    if (err instanceof Error && err.message === "USER_ALREADY_PROVISIONED") {
      return apiError(
        "ALREADY_PROVISIONED",
        "This user already belongs to a RemoteRig organization.",
        409
      );
    }
    return apiError(
      "REGISTRATION_FAILED",
      "Failed to provision customer organization.",
      500
    );
  }
}
