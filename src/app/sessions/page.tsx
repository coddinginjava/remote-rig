import { ConsoleShell } from "@/components/console-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SessionsConsole } from "@/components/sessions-console";
import { filterRigsForActor } from "@/lib/auth/rig-scope";
import { requirePageAuth } from "@/lib/auth/server";
import { listRigsForCustomer } from "@/lib/repositories/rigs";
import { listSessionsForActor } from "@/lib/repositories/sessions";

export const dynamic = "force-dynamic";

export default async function SessionsPage() {
  const guard = await requirePageAuth("/sessions");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <ConsoleShell
        user={context.user}
        customer={context.customer}
        isLocalDev={context.isLocalDev}
        activeRoute="/sessions"
      >
        <ForbiddenView role={context.role} route="/sessions" />
      </ConsoleShell>
    );
  }

  const isServiceProvider =
    context.customer.orgType === "service_provider" ||
    context.role === "remote_expert" ||
    context.role === "platform_admin";

  const [sessions, rawTenantRigs] = await Promise.all([
    listSessionsForActor(context),
    isServiceProvider ? Promise.resolve([]) : listRigsForCustomer(context.customerId),
  ]);
  const tenantRigs = filterRigsForActor(context, rawTenantRigs);
  const scopeLabel = isServiceProvider
    ? "ALL TENANTS"
    : context.role === "rig_supervisor"
      ? `${context.customer.companyName} · ${tenantRigs[0]?.rig.rigName ?? "UNASSIGNED"}`
      : context.customer.companyName;

  return (
    <ConsoleShell
      user={context.user}
      customer={context.customer}
      isLocalDev={context.isLocalDev}
      activeRoute="/sessions"
    >
      <div className="space-y-6">
        <div className="flex items-end justify-between hairline-b pb-4">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              03 // CONSULTATIONS & LIVEKIT VIDEO
            </div>
            <h1 className="text-2xl font-medium tracking-tight mt-1">
              {isServiceProvider
                ? "RemoteRig Expert Support Queue"
                : "Remote Assistance Sessions"}
            </h1>
          </div>
          <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
            {scopeLabel}
          </span>
        </div>

        <SessionsConsole
          initialSessions={sessions}
          role={context.role}
          userId={context.uid}
          tenantRigs={tenantRigs}
        />
      </div>
    </ConsoleShell>
  );
}
