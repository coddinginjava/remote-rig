import { z } from "zod";
import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  devAssignSupervisorRig,
  devCreateTenantUser,
  isLocalDevAdapterActive,
  withDevWrite,
} from "@/lib/dev/local-store";
import { ProvisionTeamUserInputSchema } from "@/lib/domain/contracts";
import { getAdminAuth } from "@/lib/firebase/admin";
import { getRigDetailForCustomer } from "@/lib/repositories/rigs";
import {
  assignSupervisorRig,
  createTenantUserProfile,
  listUsersForCustomer,
} from "@/lib/repositories/users";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "platform_admin",
    ]);
    const users = await listUsersForCustomer(ctx.customerId);
    return apiOk({ users });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to list organization users.", 500);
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

    const parsed = ProvisionTeamUserInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "VALIDATION_ERROR",
        "Invalid user provisioning payload.",
        400,
        parsed.error.flatten().fieldErrors
      );
    }

    if (parsed.data.role === "rig_supervisor") {
      if (!parsed.data.assignedRigId) {
        return apiError(
          "VALIDATION_ERROR",
          "Rig Supervisor must be assigned to one specific rig.",
          400
        );
      }
      const rigDetail = await getRigDetailForCustomer(
        ctx.customerId,
        parsed.data.assignedRigId
      );
      if (!rigDetail) {
        return apiError(
          "RIG_NOT_FOUND",
          "Assigned rig not found for this organization.",
          404
        );
      }
    }

    if (isLocalDevAdapterActive()) {
      const profile = await withDevWrite(() =>
        devCreateTenantUser({
          customerId: ctx.customerId,
          name: parsed.data.name,
          email: parsed.data.email,
          password: parsed.data.password,
          role: parsed.data.role,
          assignedRigId: parsed.data.assignedRigId ?? null,
        })
      );
      return apiOk({ user: profile }, 201);
    }

    const adminAuth = getAdminAuth();
    const createdAuthUser = await adminAuth.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      displayName: parsed.data.name,
    });

    // Strict tenancy: customerId is ALWAYS taken from the authenticated admin's ctx.customerId
    const profile = await createTenantUserProfile({
      userId: createdAuthUser.uid,
      customerId: ctx.customerId,
      name: parsed.data.name,
      email: parsed.data.email,
      role: parsed.data.role,
      assignedRigId: parsed.data.assignedRigId ?? null,
    });

    return apiOk({ user: profile }, 201);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof Error && err.message === "SUPERVISOR_RIG_REQUIRED") {
      return apiError(
        "VALIDATION_ERROR",
        "Rig Supervisor must be assigned to one specific rig.",
        400
      );
    }
    if (err instanceof Error && err.message === "RIG_NOT_FOUND") {
      return apiError(
        "RIG_NOT_FOUND",
        "Assigned rig not found for this organization.",
        404
      );
    }
    if (err instanceof Error && err.message === "EMAIL_EXISTS") {
      return apiError(
        "EMAIL_EXISTS",
        "A user with this email already exists.",
        409
      );
    }
    const firebaseCode =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
    if (firebaseCode === "auth/email-already-exists") {
      return apiError(
        "EMAIL_EXISTS",
        "A Firebase Auth account with this email already exists.",
        409
      );
    }
    return apiError("INTERNAL_ERROR", "Failed to provision user.", 500);
  }
}

const AssignRigSchema = z.object({
  userId: z.string().trim().min(3),
  assignedRigId: z.string().trim().min(3),
});

export async function PATCH(req: Request) {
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

    const parsed = AssignRigSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("VALIDATION_ERROR", "userId and assignedRigId are required.", 400);
    }

    const rigDetail = await getRigDetailForCustomer(
      ctx.customerId,
      parsed.data.assignedRigId
    );
    if (!rigDetail) {
      return apiError("RIG_NOT_FOUND", "Rig not found for this organization.", 404);
    }

    const updated = isLocalDevAdapterActive()
      ? await withDevWrite(() =>
          devAssignSupervisorRig({
            customerId: ctx.customerId,
            userId: parsed.data.userId,
            assignedRigId: parsed.data.assignedRigId,
          })
        )
      : await assignSupervisorRig({
          customerId: ctx.customerId,
          userId: parsed.data.userId,
          assignedRigId: parsed.data.assignedRigId,
        });

    return apiOk({ user: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof Error && err.message === "USER_NOT_FOUND") {
      return apiError("USER_NOT_FOUND", "Team member not found.", 404);
    }
    return apiError("INTERNAL_ERROR", "Failed to assign rig to supervisor.", 500);
  }
}
