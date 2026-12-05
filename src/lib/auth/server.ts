import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { type Customer, type Role, type UserProfile } from "@/lib/domain/contracts";
import { canRoleAccessRoute, type AppRoute } from "@/lib/auth/rbac";
import {
  DEV_SESSION_COOKIE_NAME,
  isLocalDevAdapterActive,
  verifyDevSessionToken,
} from "@/lib/dev/local-store";
import { getAdminAuth, isFirebaseAdminReady } from "@/lib/firebase/admin";
import { getCustomerById } from "@/lib/repositories/customers";
import { getUserById } from "@/lib/repositories/users";

export const SESSION_COOKIE_NAME = "__session";
export const SESSION_COOKIE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 5; // 5 days

export interface AuthContext {
  uid: string;
  email: string;
  customerId: string;
  role: Role;
  user: UserProfile;
  customer: Customer;
  isLocalDev: boolean;
}

export class AuthError extends Error {
  constructor(
    public readonly code:
      | "UNAUTHENTICATED"
      | "UNPROVISIONED"
      | "USER_DISABLED"
      | "FORBIDDEN"
      | "TENANT_NOT_FOUND"
      | "FIREBASE_NOT_CONFIGURED",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "AuthError";
  }
}

async function resolveVerifiedUid(): Promise<{ uid: string; email: string } | null> {
  if (isLocalDevAdapterActive()) {
    const cookieStore = await cookies();
    const devToken = cookieStore.get(DEV_SESSION_COOKIE_NAME)?.value;
    if (!devToken) return null;
    const uid = verifyDevSessionToken(devToken);
    if (!uid) return null;
    return { uid, email: "" };
  }

  if (!isFirebaseAdminReady()) {
    throw new AuthError(
      "FIREBASE_NOT_CONFIGURED",
      "Firebase Admin SDK is not configured in .env.local.",
      503
    );
  }

  const adminAuth = getAdminAuth();
  const headerStore = await headers();
  const authHeader = headerStore.get("authorization");

  if (authHeader?.startsWith("Bearer ")) {
    const idToken = authHeader.slice("Bearer ".length).trim();
    if (!idToken) return null;
    try {
      const decoded = await adminAuth.verifyIdToken(idToken, true);
      return { uid: decoded.uid, email: decoded.email ?? "" };
    } catch {
      return null;
    }
  }

  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) return null;

  try {
    const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);
    return { uid: decoded.uid, email: decoded.email ?? "" };
  } catch {
    return null;
  }
}

/**
 * Resolves the authenticated Firebase user and derives customerId + role strictly
 * from server-side Firestore records. Never accepts tenant ID or role from client input.
 */
export async function getAuthContext(): Promise<AuthContext | null> {
  const verified = await resolveVerifiedUid();
  if (!verified) return null;

  const user = await getUserById(verified.uid);
  if (!user) {
    throw new AuthError(
      "UNPROVISIONED",
      "Authenticated Firebase user has no provisioned RemoteRig organization profile.",
      403
    );
  }

  if (!user.active) {
    throw new AuthError(
      "USER_DISABLED",
      "This user account is deactivated.",
      403
    );
  }

  const customer = await getCustomerById(user.customerId);
  if (!customer) {
    throw new AuthError(
      "TENANT_NOT_FOUND",
      "Associated customer tenant record was not found.",
      403
    );
  }

  return {
    uid: verified.uid,
    email: verified.email || user.email,
    customerId: user.customerId,
    role: user.role,
    user,
    customer,
    isLocalDev: isLocalDevAdapterActive(),
  };
}

export async function requireApiAuth(
  allowedRoles?: readonly Role[]
): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    throw new AuthError(
      "UNAUTHENTICATED",
      "Authentication required. Please sign in.",
      401
    );
  }
  if (allowedRoles && !allowedRoles.includes(ctx.role)) {
    throw new AuthError(
      "FORBIDDEN",
      `Role '${ctx.role}' is not authorized for this operation.`,
      403
    );
  }
  return ctx;
}

/**
 * Server Component route guard: verifies session cookie + role permission before rendering.
 */
export async function requirePageAuth(route: AppRoute): Promise<
  | { status: "ok"; context: AuthContext }
  | { status: "forbidden"; context: AuthContext }
> {
  if (!isFirebaseAdminReady() && !isLocalDevAdapterActive()) {
    redirect("/login?reason=firebase_unconfigured");
  }

  let ctx: AuthContext | null = null;
  try {
    ctx = await getAuthContext();
  } catch (err) {
    if (err instanceof AuthError && err.code === "UNPROVISIONED") {
      redirect("/login?mode=complete-profile");
    }
    redirect("/login");
  }

  if (!ctx) {
    redirect("/login");
  }

  if (!canRoleAccessRoute(ctx.role, route)) {
    return { status: "forbidden", context: ctx };
  }

  return { status: "ok", context: ctx };
}

/**
 * Enforces strict tenant isolation on any customer-owned resource access.
 */
export function assertTenantAccess(
  ctx: AuthContext,
  resourceCustomerId: string
): void {
  if (ctx.role === "platform_admin") return;
  if (ctx.customerId !== resourceCustomerId) {
    throw new AuthError(
      "FORBIDDEN",
      "Cross-tenant access denied.",
      403
    );
  }
}
