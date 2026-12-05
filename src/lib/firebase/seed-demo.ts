import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import {
  type Customer,
  type Device,
  type Rig,
  type Role,
  type UserProfile,
} from "@/lib/domain/contracts";

export interface DemoQuickAccount {
  userId: string;
  name: string;
  email: string;
  role: Role;
  companyName: string;
}

const DEMO_PASSWORD = "demo12345";

const DEMO_CUSTOMERS: Array<
  Omit<Customer, "createdAt" | "emergencyPolicy">
> = [
  {
    customerId: "org_remoterig_hq",
    companyName: "RemoteRig Expert HQ",
    country: "India",
    orgType: "service_provider",
    stripeCustomerId: null,
    subscriptionId: null,
    planTier: null,
    billingStatus: "active",
  },
  {
    customerId: "cust_shell_demo",
    companyName: "Shell",
    country: "United Kingdom",
    orgType: "customer",
    stripeCustomerId: null,
    subscriptionId: null,
    planTier: null,
    billingStatus: "unsubscribed",
  },
  {
    customerId: "cust_bp_demo",
    companyName: "BP",
    country: "United Kingdom",
    orgType: "customer",
    stripeCustomerId: null,
    subscriptionId: null,
    planTier: null,
    billingStatus: "unsubscribed",
  },
];

const DEMO_RIGS: Array<Omit<Rig, "createdAt">> = [
  {
    rigId: "rig_shell_001",
    customerId: "cust_shell_demo",
    rigName: "BRENT ALPHA",
    location: "North Sea, UK",
    deviceIds: ["dev_glasses_001", "dev_glasses_002", "dev_mobile_001"],
    status: "paired",
  },
  {
    rigId: "rig_bp_001",
    customerId: "cust_bp_demo",
    rigName: "THUNDER HORSE",
    location: "Gulf of Mexico, US",
    deviceIds: ["dev_bp_001", "dev_bp_002"],
    status: "paired",
  },
];

const DEMO_DEVICES: Array<Omit<Device, "createdAt" | "lastConnectedAt">> = [
  {
    deviceId: "dev_glasses_001",
    customerId: "cust_shell_demo",
    rigId: "rig_shell_001",
    deviceType: "smart_glasses",
    deviceLabel: "RealWear Navigator 520 · Unit A1",
    cameraAngle: "Primary Helmet POV",
    pairingStatus: "paired",
  },
  {
    deviceId: "dev_glasses_002",
    customerId: "cust_shell_demo",
    rigId: "rig_shell_001",
    deviceType: "smart_glasses",
    deviceLabel: "Vuzix M400 · Manifold Unit",
    cameraAngle: "Valve Manifold Angle",
    pairingStatus: "paired",
  },
  {
    deviceId: "dev_mobile_001",
    customerId: "cust_shell_demo",
    rigId: "rig_shell_001",
    deviceType: "mobile_web",
    deviceLabel: "Rig Tripod Cam · Deck West",
    cameraAngle: "Wide Deck Overview",
    pairingStatus: "paired",
  },
  {
    deviceId: "dev_bp_001",
    customerId: "cust_bp_demo",
    rigId: "rig_bp_001",
    deviceType: "smart_glasses",
    deviceLabel: "Vuzix M400 · Thunder Horse",
    cameraAngle: "Primary Helmet POV",
    pairingStatus: "paired",
  },
  {
    deviceId: "dev_bp_002",
    customerId: "cust_bp_demo",
    rigId: "rig_bp_001",
    deviceType: "smart_glasses",
    deviceLabel: "RealWear 520 · BOP Stack",
    cameraAngle: "BOP Stack Side Angle",
    pairingStatus: "paired",
  },
];

const DEMO_USERS: Array<{
  customerId: string;
  companyName: string;
  name: string;
  email: string;
  role: Role;
  assignedRigId?: string;
  permissions: string[];
}> = [
  {
    customerId: "org_remoterig_hq",
    companyName: "RemoteRig Expert HQ",
    name: "Arjun Subramanian",
    email: "expert@remoterig.local",
    role: "remote_expert",
    permissions: ["sessions:accept", "sessions:manage"],
  },
  {
    customerId: "org_remoterig_hq",
    companyName: "RemoteRig Expert HQ",
    name: "Priya Nair",
    email: "ops@remoterig.local",
    role: "platform_admin",
    permissions: ["*"],
  },
  {
    customerId: "cust_shell_demo",
    companyName: "Shell",
    name: "Amina Hassan",
    email: "admin@shell-ops.local",
    role: "customer_billing_admin",
    permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
  },
  {
    customerId: "cust_shell_demo",
    companyName: "Shell",
    name: "David Ochieng",
    email: "supervisor@shell-ops.local",
    role: "rig_supervisor",
    assignedRigId: "rig_shell_001",
    permissions: ["rigs:read", "sessions:view", "billing:request_hours", "emergency:authorize"],
  },
  {
    customerId: "cust_shell_demo",
    companyName: "Shell",
    name: "Samuel Kamau",
    email: "tech@shell-ops.local",
    role: "technician",
    permissions: ["sessions:request", "rigs:pair"],
  },
  {
    customerId: "cust_bp_demo",
    companyName: "BP",
    name: "Chinedu Okafor",
    email: "admin@bp-ops.local",
    role: "customer_billing_admin",
    permissions: ["billing:manage", "rigs:manage", "users:manage", "emergency:authorize"],
  },
  {
    customerId: "cust_bp_demo",
    companyName: "BP",
    name: "Tariq Al-Mansoor",
    email: "tech@bp-ops.local",
    role: "technician",
    permissions: ["sessions:request", "rigs:pair"],
  },
];

let cachedDemoAccounts: DemoQuickAccount[] | null = null;
let inflightSeedPromise: Promise<DemoQuickAccount[]> | null = null;

async function runFirebaseSeed(): Promise<DemoQuickAccount[]> {
  const adminAuth = getAdminAuth();
  const db = getAdminFirestore();
  const now = new Date().toISOString();

  // Seed customers idempotently (only write if missing so runtime updates like Stripe Customer ID persist)
  await Promise.all(
    DEMO_CUSTOMERS.map(async (c) => {
      const ref = db.collection("customers").doc(c.customerId);
      const snap = await ref.get();
      if (!snap.exists) {
        const record: Customer = {
          ...c,
          emergencyPolicy: {
            allowedRoles: ["rig_supervisor", "customer_billing_admin"],
            requireSupervisorApproval: false,
            policyVersion: 1,
            updatedAt: now,
            updatedByUserId: "system_seed",
          },
          createdAt: now,
        };
        await ref.set(record);
      }
    })
  );

  // Seed initial rigs & devices only if rig_shell_001 hasn't been seeded yet
  const shellRigSnap = await db.collection("rigs").doc("rig_shell_001").get();
  if (!shellRigSnap.exists) {
    const batch = db.batch();
    for (const r of DEMO_RIGS) {
      const rigRef = db.collection("rigs").doc(r.rigId);
      batch.set(
        rigRef,
        {
          ...r,
          createdAt: now,
        } satisfies Rig,
        { merge: true }
      );
    }
    for (const d of DEMO_DEVICES) {
      const devRef = db.collection("devices").doc(d.deviceId);
      batch.set(
        devRef,
        {
          ...d,
          lastConnectedAt: now,
          createdAt: now,
        } satisfies Device,
        { merge: true }
      );
    }
    await batch.commit();
  }

  // Ensure all 7 demo users exist in Firebase Auth AND Firestore users/{uid}
  const accounts = await Promise.all(
    DEMO_USERS.map(async (u): Promise<DemoQuickAccount> => {
      let uid: string;
      try {
        const existing = await adminAuth.getUserByEmail(u.email);
        uid = existing.uid;
      } catch {
        const created = await adminAuth.createUser({
          email: u.email,
          password: DEMO_PASSWORD,
          displayName: u.name,
        });
        uid = created.uid;
      }

      const userRef = db.collection("users").doc(uid);
      const userSnap = await userRef.get();
      if (!userSnap.exists) {
        const profile: UserProfile = {
          userId: uid,
          customerId: u.customerId,
          name: u.name,
          email: u.email,
          role: u.role,
          ...(u.assignedRigId ? { assignedRigId: u.assignedRigId } : {}),
          permissions: u.permissions,
          active: true,
          createdAt: now,
        };
        await userRef.set(profile);
      }

      return {
        userId: uid,
        name: u.name,
        email: u.email,
        role: u.role,
        companyName: u.companyName,
      };
    })
  );

  cachedDemoAccounts = accounts;
  return accounts;
}

export async function ensureFirebaseDemoSeeded(): Promise<DemoQuickAccount[]> {
  if (cachedDemoAccounts) return cachedDemoAccounts;
  if (!inflightSeedPromise) {
    inflightSeedPromise = runFirebaseSeed().finally(() => {
      inflightSeedPromise = null;
    });
  }
  return inflightSeedPromise;
}
