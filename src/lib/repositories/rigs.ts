import crypto from "crypto";
import {
  type Device,
  type DeviceType,
  type PairingTokenRecord,
  type Rig,
  type RigWithDevices,
} from "@/lib/domain/contracts";
import {
  devCreatePairingToken,
  devCreateRig,
  devGetDeviceWithRig,
  devGetRigDetailForCustomer,
  devListRigsForCustomer,
  devPairDeviceWithToken,
  devRevokeDevice,
  devUpdateRig,
  isLocalDevAdapterActive,
  withDevRead,
  withDevWrite,
} from "@/lib/dev/local-store";
import { getAdminFirestore } from "@/lib/firebase/admin";

const RIGS_COL = "rigs";
const DEVICES_COL = "devices";
const TOKENS_COL = "pairingTokens";

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export class PairingError extends Error {
  constructor(
    public readonly code:
      | "PAIR_TOKEN_INVALID"
      | "PAIR_TOKEN_EXPIRED"
      | "PAIR_TOKEN_ALREADY_USED"
      | "PAIR_TOKEN_CROSS_TENANT"
      | "RIG_NOT_FOUND"
      | "RIG_INACTIVE",
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "PairingError";
  }
}

function mapPairingError(err: unknown): never {
  if (err instanceof PairingError) throw err;
  const msg = err instanceof Error ? err.message : "";
  switch (msg) {
    case "PAIR_TOKEN_INVALID":
      throw new PairingError("PAIR_TOKEN_INVALID", "Invalid QR pairing code.", 404);
    case "PAIR_TOKEN_EXPIRED":
      throw new PairingError(
        "PAIR_TOKEN_EXPIRED",
        "QR pairing code has expired. Generate a fresh code in Rigs.",
        410
      );
    case "PAIR_TOKEN_ALREADY_USED":
      throw new PairingError(
        "PAIR_TOKEN_ALREADY_USED",
        "This QR pairing code has already been consumed.",
        409
      );
    case "PAIR_TOKEN_CROSS_TENANT":
      throw new PairingError(
        "PAIR_TOKEN_CROSS_TENANT",
        "Pairing code belongs to a different customer organization.",
        403
      );
    case "RIG_INACTIVE":
      throw new PairingError(
        "RIG_INACTIVE",
        "This rig is deactivated and cannot be paired.",
        409
      );
    case "RIG_NOT_FOUND":
      throw new PairingError("RIG_NOT_FOUND", "Rig not found.", 404);
    default:
      throw err;
  }
}

export async function listRigsForCustomer(
  customerId: string
): Promise<RigWithDevices[]> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devListRigsForCustomer(customerId));
  }

  const db = getAdminFirestore();
  const [rigsSnap, devicesSnap, tokensSnap] = await Promise.all([
    db.collection(RIGS_COL).where("customerId", "==", customerId).get(),
    db.collection(DEVICES_COL).where("customerId", "==", customerId).get(),
    db
      .collection(TOKENS_COL)
      .where("customerId", "==", customerId)
      .where("usedAt", "==", null)
      .get(),
  ]);

  const deviceMap = new Map<string, Device>();
  for (const doc of devicesSnap.docs) {
    const dev = doc.data() as Device;
    deviceMap.set(dev.deviceId, dev);
  }

  const nowMs = Date.now();
  const activeExpiryByRig = new Map<string, string>();
  for (const doc of tokensSnap.docs) {
    const tok = doc.data() as PairingTokenRecord;
    if (Date.parse(tok.expiresAt) > nowMs) {
      const existing = activeExpiryByRig.get(tok.rigId);
      if (!existing || tok.expiresAt > existing) {
        activeExpiryByRig.set(tok.rigId, tok.expiresAt);
      }
    }
  }

  return rigsSnap.docs
    .map((doc) => doc.data() as Rig)
    .sort((a, b) => a.rigName.localeCompare(b.rigName))
    .map((rig) => {
      const devices = (rig.deviceIds ?? [])
        .map((id) => deviceMap.get(id))
        .filter((d): d is Device => d !== undefined)
        .filter((d) => d.pairingStatus === "paired");
      return {
        rig,
        devices,
        activePairingExpiresAt: activeExpiryByRig.get(rig.rigId) ?? null,
      };
    });
}

export async function getRigDetailForCustomer(
  customerId: string,
  rigId: string
): Promise<RigWithDevices | null> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetRigDetailForCustomer(customerId, rigId));
  }

  const db = getAdminFirestore();
  const rigSnap = await db.collection(RIGS_COL).doc(rigId).get();
  if (!rigSnap.exists) return null;
  const rig = rigSnap.data() as Rig;
  if (rig.customerId !== customerId) return null;

  const devSnap = await db
    .collection(DEVICES_COL)
    .where("customerId", "==", customerId)
    .where("rigId", "==", rigId)
    .where("pairingStatus", "==", "paired")
    .get();

  const devices = devSnap.docs
    .map((doc) => doc.data() as Device)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const tokSnap = await db
    .collection(TOKENS_COL)
    .where("customerId", "==", customerId)
    .where("rigId", "==", rigId)
    .where("usedAt", "==", null)
    .get();

  const nowMs = Date.now();
  let activePairingExpiresAt: string | null = null;
  for (const doc of tokSnap.docs) {
    const tok = doc.data() as PairingTokenRecord;
    if (
      Date.parse(tok.expiresAt) > nowMs &&
      (!activePairingExpiresAt || tok.expiresAt > activePairingExpiresAt)
    ) {
      activePairingExpiresAt = tok.expiresAt;
    }
  }

  return { rig, devices, activePairingExpiresAt };
}

export async function createRig(params: {
  customerId: string;
  rigName: string;
  location: string;
}): Promise<Rig> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devCreateRig(params));
  }

  const db = getAdminFirestore();
  const rigId = `rig_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const rig: Rig = {
    rigId,
    customerId: params.customerId,
    rigName: params.rigName,
    location: params.location,
    deviceIds: [],
    status: "unpaired",
    createdAt: new Date().toISOString(),
  };

  await db.collection(RIGS_COL).doc(rigId).set(rig);
  return rig;
}

export async function updateRig(params: {
  customerId: string;
  rigId: string;
  rigName?: string;
  location?: string;
  status?: "unpaired" | "inactive";
}): Promise<Rig | null> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devUpdateRig(params));
  }

  const db = getAdminFirestore();
  const rigRef = db.collection(RIGS_COL).doc(params.rigId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(rigRef);
    if (!snap.exists) return null;
    const rig = snap.data() as Rig;
    if (rig.customerId !== params.customerId) return null;

    if (params.status === "inactive" || params.status === "unpaired") {
      for (const devId of rig.deviceIds ?? []) {
        tx.update(db.collection(DEVICES_COL).doc(devId), {
          pairingStatus: "revoked",
        });
      }
    }

    const updated: Rig = {
      ...rig,
      ...(params.rigName ? { rigName: params.rigName } : {}),
      ...(params.location ? { location: params.location } : {}),
      ...(params.status
        ? {
            status: params.status,
            ...(params.status === "inactive" || params.status === "unpaired"
              ? { deviceIds: [] }
              : {}),
          }
        : {}),
    };

    tx.set(rigRef, updated);
    return updated;
  });
}

export async function createPairingToken(params: {
  customerId: string;
  rigId: string;
  actorUserId: string;
  ttlSeconds: number;
}): Promise<{ rawToken: string; expiresAt: string }> {
  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devCreatePairingToken(params));
    }

    const db = getAdminFirestore();
    const rigRef = db.collection(RIGS_COL).doc(params.rigId);
    const rigSnap = await rigRef.get();
    if (!rigSnap.exists) {
      throw new Error("RIG_NOT_FOUND");
    }
    const rig = rigSnap.data() as Rig;
    if (rig.customerId !== params.customerId) {
      throw new Error("RIG_NOT_FOUND");
    }
    if (rig.status === "inactive") {
      throw new Error("RIG_INACTIVE");
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + params.ttlSeconds * 1000
    ).toISOString();
    const rawToken = `RRP-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
    const tokenHash = hashToken(rawToken);

    const record: PairingTokenRecord = {
      tokenHash,
      customerId: params.customerId,
      rigId: params.rigId,
      expiresAt,
      usedAt: null,
      pairedDeviceId: null,
      createdByUserId: params.actorUserId,
      createdAt: now.toISOString(),
    };

    await db.collection(TOKENS_COL).doc(tokenHash).set(record);
    return { rawToken, expiresAt };
  } catch (err) {
    mapPairingError(err);
  }
}

export async function pairDeviceWithToken(params: {
  rawToken: string;
  actorCustomerId: string;
  actorUserId?: string;
  deviceType: DeviceType;
  deviceLabel?: string;
  cameraAngle?: string;
}): Promise<{ device: Device; rig: Rig; siblingDevices: Device[] }> {
  try {
    if (isLocalDevAdapterActive()) {
      return await withDevWrite(() => devPairDeviceWithToken(params));
    }

    const db = getAdminFirestore();
    const tokenHash = hashToken(params.rawToken.trim());
    const tokenRef = db.collection(TOKENS_COL).doc(tokenHash);

    return await db.runTransaction(async (tx) => {
      const tokenSnap = await tx.get(tokenRef);
      if (!tokenSnap.exists) {
        throw new Error("PAIR_TOKEN_INVALID");
      }
      const tokenRec = tokenSnap.data() as PairingTokenRecord;

      if (tokenRec.customerId !== params.actorCustomerId) {
        throw new Error("PAIR_TOKEN_CROSS_TENANT");
      }
      if (tokenRec.usedAt !== null) {
        throw new Error("PAIR_TOKEN_ALREADY_USED");
      }
      if (Date.parse(tokenRec.expiresAt) <= Date.now()) {
        throw new Error("PAIR_TOKEN_EXPIRED");
      }

      const rigRef = db.collection(RIGS_COL).doc(tokenRec.rigId);
      const rigSnap = await tx.get(rigRef);
      if (!rigSnap.exists) {
        throw new Error("RIG_NOT_FOUND");
      }
      const rig = rigSnap.data() as Rig;
      if (rig.customerId !== params.actorCustomerId) {
        throw new Error("RIG_NOT_FOUND");
      }
      if (rig.status === "inactive") {
        throw new Error("RIG_INACTIVE");
      }

      const existingIds = Array.isArray(rig.deviceIds) ? rig.deviceIds : [];
      const siblingSnaps = await Promise.all(
        existingIds.map((id) => tx.get(db.collection(DEVICES_COL).doc(id)))
      );
      const activeSiblings = siblingSnaps
        .filter((s) => s.exists)
        .map((s) => s.data() as Device)
        .filter((d) => d.pairingStatus === "paired");

      const now = new Date().toISOString();
      const angleNumber = activeSiblings.length + 1;

      const deviceId = `dev_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const device: Device = {
        deviceId,
        customerId: params.actorCustomerId,
        rigId: rig.rigId,
        deviceType: params.deviceType,
        deviceLabel:
          params.deviceLabel?.trim() ||
          (params.deviceType === "smart_glasses"
            ? `Smart Glasses #${angleNumber}`
            : `Mobile HUD #${angleNumber}`),
        cameraAngle: params.cameraAngle?.trim() || `Camera Angle ${angleNumber}`,
        pairingStatus: "paired",
        ...(params.actorUserId ? { pairedByUserId: params.actorUserId } : {}),
        lastConnectedAt: now,
        createdAt: now,
      };

      const updatedRig: Rig = {
        ...rig,
        deviceIds: [...existingIds, deviceId],
        status: "paired",
      };

      tx.set(db.collection(DEVICES_COL).doc(deviceId), device);
      tx.set(rigRef, updatedRig);
      tx.update(tokenRef, {
        usedAt: now,
        pairedDeviceId: deviceId,
      });

      return {
        device,
        rig: updatedRig,
        siblingDevices: [...activeSiblings, device],
      };
    });
  } catch (err) {
    mapPairingError(err);
  }
}

export async function revokeDeviceFromRig(params: {
  customerId: string;
  deviceId: string;
}): Promise<{ device: Device; rig: Rig } | null> {
  if (isLocalDevAdapterActive()) {
    return withDevWrite(() => devRevokeDevice(params));
  }

  const db = getAdminFirestore();
  const deviceRef = db.collection(DEVICES_COL).doc(params.deviceId);

  return db.runTransaction(async (tx) => {
    const devSnap = await tx.get(deviceRef);
    if (!devSnap.exists) return null;
    const device = devSnap.data() as Device;
    if (device.customerId !== params.customerId) return null;

    const rigRef = db.collection(RIGS_COL).doc(device.rigId);
    const rigSnap = await tx.get(rigRef);
    if (!rigSnap.exists) return null;
    const rig = rigSnap.data() as Rig;
    if (rig.customerId !== params.customerId) return null;

    const updatedDevice: Device = { ...device, pairingStatus: "revoked" };
    const remainingIds = (rig.deviceIds ?? []).filter(
      (id) => id !== params.deviceId
    );
    const updatedRig: Rig = {
      ...rig,
      deviceIds: remainingIds,
      status:
        rig.status === "inactive"
          ? "inactive"
          : remainingIds.length > 0
            ? "paired"
            : "unpaired",
    };

    tx.set(deviceRef, updatedDevice);
    tx.set(rigRef, updatedRig);
    return { device: updatedDevice, rig: updatedRig };
  }).then(async (res) => {
    if (!res) return null;
    const reqSnap = await db
      .collection("sessions")
      .where("customerId", "==", params.customerId)
      .where("deviceId", "==", params.deviceId)
      .where("status", "==", "Requested")
      .get();
    if (!reqSnap.empty) {
      const now = new Date().toISOString();
      const batch = db.batch();
      for (const doc of reqSnap.docs) {
        batch.update(doc.ref, {
          status: "Cancelled",
          cancelledAt: now,
          failureReason: "Device removed by administrator",
        });
      }
      await batch.commit();
    }
    return res;
  });
}

export async function getDeviceWithRigForCustomer(
  customerId: string,
  deviceId: string
): Promise<{ device: Device; rig: Rig; siblingDevices: Device[] } | null> {
  if (isLocalDevAdapterActive()) {
    return withDevRead(() => devGetDeviceWithRig(customerId, deviceId));
  }

  const db = getAdminFirestore();
  const devSnap = await db.collection(DEVICES_COL).doc(deviceId).get();
  if (!devSnap.exists) return null;
  const device = devSnap.data() as Device;
  if (device.customerId !== customerId) return null;

  const rigSnap = await db.collection(RIGS_COL).doc(device.rigId).get();
  if (!rigSnap.exists) return null;
  const rig = rigSnap.data() as Rig;
  if (rig.customerId !== customerId) return null;

  const siblingsSnap = await db
    .collection(DEVICES_COL)
    .where("customerId", "==", customerId)
    .where("rigId", "==", rig.rigId)
    .where("pairingStatus", "==", "paired")
    .get();

  const siblingDevices = siblingsSnap.docs
    .map((d) => d.data() as Device)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return { device, rig, siblingDevices };
}
