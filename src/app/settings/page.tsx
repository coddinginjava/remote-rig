import { ConsoleShell } from "@/components/console-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { SettingsTeamPanel } from "@/components/settings-team-panel";
import { requirePageAuth } from "@/lib/auth/server";
import { ROLE_LABELS } from "@/lib/domain/contracts";
import { listRigsForCustomer } from "@/lib/repositories/rigs";
import { listUsersForCustomer } from "@/lib/repositories/users";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const guard = await requirePageAuth("/settings");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <ConsoleShell
        user={context.user}
        customer={context.customer}
        activeRoute="/settings"
      >
        <ForbiddenView role={context.role} route="/settings" />
      </ConsoleShell>
    );
  }

  const [users, rigsWithDevices] = await Promise.all([
    listUsersForCustomer(context.customerId),
    listRigsForCustomer(context.customerId),
  ]);
  const canManageUsers =
    context.role === "customer_billing_admin" ||
    context.role === "platform_admin";
  const tenantRigs = rigsWithDevices.map((r) => r.rig);

  return (
    <ConsoleShell
      user={context.user}
      customer={context.customer}
      isLocalDev={context.isLocalDev}
      activeRoute="/settings"
    >
      <div className="space-y-6">
        <div className="flex items-end justify-between hairline-b pb-4">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              05 // TENANT & GOVERNANCE
            </div>
            <h1 className="text-2xl font-medium tracking-tight mt-1">
              Organization Settings
            </h1>
          </div>
          <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
            POLICY v{context.customer.emergencyPolicy.policyVersion}
          </span>
        </div>

        <SettingsTeamPanel
          initialUsers={users}
          canManageUsers={canManageUsers}
          tenantRigs={tenantRigs}
        />

        <div className="surface-panel p-5 space-y-3">
          <div className="flex items-center justify-between hairline-b pb-3">
            <h2 className="text-base font-medium">
              Emergency Authorization Policy
            </h2>
            <span className="font-mono-tech text-[11px] uppercase text-[var(--ink-secondary)]">
              EDITABLE IN PHASE 6
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono-tech">
            <div className="surface-panel-alt p-3 space-y-1">
              <div className="text-[var(--ink-secondary)] uppercase">
                Allowed Roles
              </div>
              <div>
                {context.customer.emergencyPolicy.allowedRoles
                  .map((r) => ROLE_LABELS[r])
                  .join(", ")}
              </div>
            </div>
            <div className="surface-panel-alt p-3 space-y-1">
              <div className="text-[var(--ink-secondary)] uppercase">
                Supervisor Approval Mode
              </div>
              <div>
                {context.customer.emergencyPolicy.requireSupervisorApproval
                  ? "REQUIRED"
                  : "IMMEDIATE ON AUTHORIZED FLAG"}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
