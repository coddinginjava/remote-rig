import { type AuthContext } from "@/lib/auth/server";
import { type Device, type Rig } from "@/lib/domain/contracts";

export function getSupervisorAssignedRigId(ctx: AuthContext): string | null {
  if (ctx.role !== "rig_supervisor") return null;
  return ctx.user.assignedRigId ?? null;
}

export function canActorAccessRig(ctx: AuthContext, rigId: string): boolean {
  if (ctx.role !== "rig_supervisor") return true;
  return Boolean(ctx.user.assignedRigId && ctx.user.assignedRigId === rigId);
}

export function canActorAccessDevice(ctx: AuthContext, device: Device): boolean {
  if (!canActorAccessRig(ctx, device.rigId)) return false;
  if (ctx.role === "technician") {
    return device.pairedByUserId === ctx.uid;
  }
  return true;
}

export function filterRigsForActor<T extends { rig: Rig; devices?: Device[] }>(
  ctx: AuthContext,
  rigs: T[]
): T[] {
  let scoped = rigs;
  if (ctx.role === "rig_supervisor") {
    const assignedRigId = ctx.user.assignedRigId;
    if (!assignedRigId) return [];
    scoped = scoped.filter((item) => item.rig.rigId === assignedRigId);
  }
  if (ctx.role === "technician") {
    scoped = scoped.map((item) =>
      Array.isArray(item.devices)
        ? {
            ...item,
            devices: item.devices.filter((d) => d.pairedByUserId === ctx.uid),
          }
        : item
    );
  }
  return scoped;
}

export function filterDeviceSummariesForActor<T extends { device: Device }>(
  ctx: AuthContext,
  summaries: T[]
): T[] {
  if (ctx.role !== "rig_supervisor") return summaries;
  const assignedRigId = ctx.user.assignedRigId;
  if (!assignedRigId) return [];
  return summaries.filter((item) => item.device.rigId === assignedRigId);
}
