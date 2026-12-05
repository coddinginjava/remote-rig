import { ConsoleShell } from "@/components/console-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { RigsConsole } from "@/components/rigs-console";
import {
  filterDeviceSummariesForActor,
  filterRigsForActor,
} from "@/lib/auth/rig-scope";
import { requirePageAuth } from "@/lib/auth/server";
import { listCustomerDeviceSummaries } from "@/lib/repositories/billing-ledger";
import { listRigsForCustomer } from "@/lib/repositories/rigs";

export const dynamic = "force-dynamic";

export default async function RigsPage() {
  const guard = await requirePageAuth("/rigs");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <ConsoleShell
        user={context.user}
        customer={context.customer}
        isLocalDev={context.isLocalDev}
        activeRoute="/rigs"
      >
        <ForbiddenView role={context.role} route="/rigs" />
      </ConsoleShell>
    );
  }

  const [allRigs, allDeviceSummaries] = await Promise.all([
    listRigsForCustomer(context.customerId),
    listCustomerDeviceSummaries(context.customerId),
  ]);
  const rigs = filterRigsForActor(context, allRigs);
  const deviceSummaries = filterDeviceSummariesForActor(
    context,
    allDeviceSummaries
  );
  const hoursByDevice = Object.fromEntries(
    deviceSummaries.map((d) => [d.device.deviceId, d.summary])
  );
  const canManageRigs =
    context.role === "customer_billing_admin" ||
    context.role === "platform_admin";
  const canSeeDeviceHours =
    canManageRigs || context.role === "rig_supervisor";
  const totalFleetMinutes = deviceSummaries.reduce(
    (sum, d) => sum + d.summary.totalMinutesRemaining,
    0
  );
  const supervisorRigName =
    context.role === "rig_supervisor"
      ? (rigs[0]?.rig.rigName ?? "UNASSIGNED")
      : null;

  return (
    <ConsoleShell
      user={context.user}
      customer={context.customer}
      isLocalDev={context.isLocalDev}
      activeRoute="/rigs"
    >
      <div className="space-y-6">
        <div className="flex items-end justify-between hairline-b pb-4">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              02 // RIG FLEET &amp; {canManageRigs ? "PAIRING" : "HOURS"}
            </div>
            <h1 className="text-2xl font-medium tracking-tight mt-1">
              {supervisorRigName ? `${supervisorRigName} · Devices` : "Oil Rigs & Smart Glasses"}
            </h1>
          </div>
          {canManageRigs ? (
            <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
              QR TOKEN TTL: 300s
            </span>
          ) : canSeeDeviceHours ? (
            <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]">
              {supervisorRigName} HOURS LEFT: {(totalFleetMinutes / 60).toFixed(2)}h
            </span>
          ) : null}
        </div>

        <RigsConsole
          initialRigs={rigs}
          canManageRigs={canManageRigs}
          hoursByDevice={hoursByDevice}
          canRequestTopup={canSeeDeviceHours}
        />
      </div>
    </ConsoleShell>
  );
}
