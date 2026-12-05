import { type BillingAddress, type Customer, type Role } from "@/lib/domain/contracts";
import {
  devGetCustomerById,
  devUpdateCustomerStripeState,
  isLocalDevAdapterActive,
  withDevRead,
  withDevWrite,
} from "@/lib/dev/local-store";
import { getAdminFirestore } from "@/lib/firebase/admin";

const COLLECTION = "customers";

export function buildDefaultEmergencyPolicy(
  actorUserId: string,
  timestamp: string
): Customer["emergencyPolicy"] {
  return {
    allowedRoles: ["rig_supervisor", "customer_billing_admin"],
    requireSupervisorApproval: false,
    policyVersion: 1,
    updatedAt: timestamp,
    updatedByUserId: actorIdOrDefault(actorUserId),
  };
}

function actorIdOrDefault(actorUserId: string): string {
  return actorUserId || "system";
}

export async function getCustomerById(
  customerId: string
): Promise<Customer | null> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetCustomerById(customerId));
  }
  const db = getAdminFirestore();
  const snap = await db.collection(COLLECTION).doc(customerId).get();
  if (!snap.exists) return null;
  return snap.data() as Customer;
}

export async function updateCustomerEmergencyPolicy(
  customerId: string,
  allowedRoles: Role[],
  requireSupervisorApproval: boolean,
  actorUserId: string
): Promise<Customer> {
  const db = getAdminFirestore();
  const ref = db.collection(COLLECTION).doc(customerId);
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new Error("Customer record not found.");
    }
    const existing = snap.data() as Customer;
    const nextPolicy: Customer["emergencyPolicy"] = {
      allowedRoles,
      requireSupervisorApproval,
      policyVersion: (existing.emergencyPolicy?.policyVersion ?? 0) + 1,
      updatedAt: now,
      updatedByUserId: actorUserId,
    };
    tx.update(ref, { emergencyPolicy: nextPolicy });
    return {
      ...existing,
      emergencyPolicy: nextPolicy,
    };
  });
}

export async function updateCustomerStripeState(
  customerId: string,
  patch: {
    stripeCustomerId?: string | null;
    stripeTestClockId?: string | null;
    testClockFrozenTime?: number | null;
    taxIdValue?: string | null;
    taxIdType?: string | null;
    billingStatus?: Customer["billingStatus"];
    billingAddress?: BillingAddress | null;
    country?: string;
  }
): Promise<Customer | null> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devUpdateCustomerStripeState(customerId, patch));
  }
  const db = getAdminFirestore();
  const ref = db.collection(COLLECTION).doc(customerId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const existing = snap.data() as Customer;
  const cleanPatch = {
    ...(patch.stripeCustomerId !== undefined
      ? { stripeCustomerId: patch.stripeCustomerId }
      : {}),
    ...(patch.stripeTestClockId !== undefined
      ? { stripeTestClockId: patch.stripeTestClockId }
      : {}),
    ...(patch.testClockFrozenTime !== undefined
      ? { testClockFrozenTime: patch.testClockFrozenTime }
      : {}),
    ...(patch.taxIdValue !== undefined ? { taxIdValue: patch.taxIdValue } : {}),
    ...(patch.taxIdType !== undefined ? { taxIdType: patch.taxIdType } : {}),
    ...(patch.billingStatus ? { billingStatus: patch.billingStatus } : {}),
    ...(patch.billingAddress !== undefined
      ? { billingAddress: patch.billingAddress }
      : {}),
    ...(patch.country ? { country: patch.country } : {}),
  };
  const updated: Customer = { ...existing, ...cleanPatch };
  await ref.update(cleanPatch);
  return updated;
}
