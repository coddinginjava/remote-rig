import { cookies } from "next/headers";
import { ForbiddenView } from "@/components/forbidden-view";
import { RigHudClient } from "@/components/rig-hud-client";
import { PAIRED_DEVICE_COOKIE } from "@/lib/api/devices-cookie";
import {
  canActorAccessDevice,
  filterRigsForActor,
} from "@/lib/auth/rig-scope";
import { requirePageAuth } from "@/lib/auth/server";
import { getServerEnv } from "@/lib/env";
import {
  getDeviceWithRigForCustomer,
  listRigsForCustomer,
} from "@/lib/repositories/rigs";
import { getDeviceHoursSummary } from "@/lib/repositories/billing-ledger";

export const dynamic = "force-dynamic";

export default async function RigHudPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const guard = await requirePageAuth("/rig");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] p-4">
        <ForbiddenView role={context.role} route="/rig" />
      </div>
    );
  }

  const params = await searchParams;
  const env = getServerEnv();
  const cookieStore = await cookies();
  const cookieDeviceId = cookieStore.get(PAIRED_DEVICE_COOKIE)?.value;
  const allTenantRigs = await listRigsForCustomer(context.customerId);
  const tenantRigs = filterRigsForActor(context, allTenantRigs);

  // If ?code= was passed from a QR scan, open directly to pairing form
  let initialPaired = null;
  let cookieWasRevoked = false;
  if (!params.code) {
    if (cookieDeviceId) {
      const candidate = await getDeviceWithRigForCustomer(
        context.customerId,
        cookieDeviceId
      );
      if (
        candidate &&
        candidate.device.pairingStatus === "paired" &&
        candidate.rig.status === "paired" &&
        canActorAccessDevice(context, candidate.device)
      ) {
        initialPaired = candidate;
      } else {
        cookieWasRevoked = true;
      }
    }

    if (!initialPaired && !cookieWasRevoked) {
      // Auto-select only a still-active device explicitly paired by this user (never fall back to unrelated tenant devices)
      const userPairedRig = tenantRigs.find((r) =>
        r.devices.some((d) => d.pairedByUserId === context.uid)
      );
      const userPairedDevice = userPairedRig?.devices.find(
        (d) => d.pairedByUserId === context.uid
      );

      if (userPairedDevice) {
        const resolved = await getDeviceWithRigForCustomer(
          context.customerId,
          userPairedDevice.deviceId
        );
        if (
          resolved &&
          resolved.device.pairingStatus === "paired" &&
          resolved.rig.status === "paired" &&
          canActorAccessDevice(context, resolved.device)
        ) {
          initialPaired = resolved;
        }
      }
    }
  }

  const initialTotalMinutes = initialPaired
    ? (await getDeviceHoursSummary(context.customerId, initialPaired.device.deviceId))
        .totalMinutesRemaining
    : 0;

  return (
    <RigHudClient
      companyName={context.customer.companyName}
      role={context.role}
      userId={context.uid}
      afterHoursWindow={`${env.AFTER_HOURS_UTC_START}–${env.AFTER_HOURS_UTC_END}`}
      initialPairingCode={params.code ?? ""}
      initialPaired={initialPaired}
      initialTotalMinutes={initialTotalMinutes}
      tenantRigs={tenantRigs}
    />
  );
}
