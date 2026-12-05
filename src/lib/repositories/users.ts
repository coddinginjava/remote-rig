import crypto from "crypto";
import {
  type Customer,
  type Role,
  type UserProfile,
} from "@/lib/domain/contracts";
import {
  devGetUserById,
  devListUsersForCustomer,
  isLocalDevAdapterActive,
  withDevRead,
} from "@/lib/dev/local-store";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { buildDefaultEmergencyPolicy } from "@/lib/repositories/customers";

const USERS_COLLECTION = "users";
const CUSTOMERS_COLLECTION = "customers";

export async function getUserById(userId: string): Promise<UserProfile | null> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetUserById(userId));
  }
  const db = getAdminFirestore();
  const snap = await db.collection(USERS_COLLECTION).doc(userId).get();
  if (!snap.exists) return null;
  return snap.data() as UserProfile;
}

/**
 * Strict tenant isolation: always scopes team queries to the caller's customerId.
 */
export async function listUsersForCustomer(
  customerId: string
): Promise<UserProfile[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListUsersForCustomer(customerId));
  }
  const db = getAdminFirestore();
  const snap = await db
    .collection(USERS_COLLECTION)
    .where("customerId", "==", customerId)
    .get();

  return snap.docs
    .map((doc) => doc.data() as UserProfile)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Atomically registers a new customer organization and assigns the authenticated
 * Firebase user as its initial customer_billing_admin. Fails closed if the user
 * already belongs to a customer so existing tenants/roles cannot be overwritten.
 */
export async function registerCustomerAndAdmin(params: {
  userId: string;
  email: string;
  name: string;
  companyName: string;
  country: string;
}): Promise<{ customer: Customer; user: UserProfile }> {
  const db = getAdminFirestore();
  const userRef = db.collection(USERS_COLLECTION).doc(params.userId);
  const customerId = `cust_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const customerRef = db.collection(CUSTOMERS_COLLECTION).doc(customerId);
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const existingUser = await tx.get(userRef);
    if (existingUser.exists) {
      throw new Error("USER_ALREADY_PROVISIONED");
    }

    const customer: Customer = {
      customerId,
      companyName: params.companyName,
      country: params.country,
      stripeCustomerId: null,
      subscriptionId: null,
      planTier: null,
      billingStatus: "unsubscribed",
      emergencyPolicy: buildDefaultEmergencyPolicy(params.userId, now),
      createdAt: now,
    };

    const user: UserProfile = {
      userId: params.userId,
      customerId,
      name: params.name,
      email: params.email,
      role: "customer_billing_admin",
      permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
      active: true,
      createdAt: now,
    };

    tx.set(customerRef, customer);
    tx.set(userRef, user);

    return { customer, user };
  });
}

export async function createTenantUserProfile(params: {
  userId: string;
  customerId: string;
  name: string;
  email: string;
  role: Role;
  assignedRigId?: string | null;
}): Promise<UserProfile> {
  const db = getAdminFirestore();
  const userRef = db.collection(USERS_COLLECTION).doc(params.userId);
  const now = new Date().toISOString();

  const permissionsByRole: Record<Role, string[]> = {
    technician: ["sessions:request", "rigs:pair"],
    remote_expert: ["sessions:accept", "sessions:manage"],
    rig_supervisor: ["rigs:read", "sessions:view", "billing:request_hours", "emergency:authorize"],
    customer_billing_admin: [
      "billing:manage",
      "rigs:manage",
      "users:manage",
      "emergency:authorize",
    ],
    platform_admin: ["*"],
  };

  const profile: UserProfile = {
    userId: params.userId,
    customerId: params.customerId,
    name: params.name,
    email: params.email,
    role: params.role,
    ...(params.role === "rig_supervisor" && params.assignedRigId
      ? { assignedRigId: params.assignedRigId }
      : {}),
    permissions: permissionsByRole[params.role],
    active: true,
    createdAt: now,
  };

  await userRef.set(profile);
  return profile;
}

export async function assignSupervisorRig(params: {
  customerId: string;
  userId: string;
  assignedRigId: string;
}): Promise<UserProfile> {
  const db = getAdminFirestore();
  const userRef = db.collection(USERS_COLLECTION).doc(params.userId);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new Error("USER_NOT_FOUND");
  }
  const existing = snap.data() as UserProfile;
  if (existing.customerId !== params.customerId) {
    throw new Error("FORBIDDEN");
  }
  await userRef.update({ assignedRigId: params.assignedRigId });
  return {
    ...existing,
    assignedRigId: params.assignedRigId,
  };
}
