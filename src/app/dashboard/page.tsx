import Link from "next/link";
import { CompanyLogo } from "@/components/company-logo";
import { ConsoleShell } from "@/components/console-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import {
  filterDeviceSummariesForActor,
  filterRigsForActor,
} from "@/lib/auth/rig-scope";
import { requirePageAuth } from "@/lib/auth/server";
import { ROLE_LABELS } from "@/lib/domain/contracts";
import { getIntegrationReadiness, getServerEnv } from "@/lib/env";
import { listCustomerDeviceSummaries } from "@/lib/repositories/billing-ledger";
import { listRigsForCustomer } from "@/lib/repositories/rigs";
import { listSessionsForActor } from "@/lib/repositories/sessions";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const guard = await requirePageAuth("/dashboard");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <ConsoleShell
        user={context.user}
        customer={context.customer}
        isLocalDev={context.isLocalDev}
        activeRoute="/dashboard"
      >
        <ForbiddenView role={context.role} route="/dashboard" />
      </ConsoleShell>
    );
  }

  const env = getServerEnv();
  const readiness = getIntegrationReadiness();
  const isServiceProvider =
    context.customer.orgType === "service_provider" ||
    context.role === "remote_expert" ||
    context.role === "platform_admin";
  const isSupervisor = context.role === "rig_supervisor";
  const [rawRigs, sessions, rawDeviceSummaries] = await Promise.all([
    isServiceProvider
      ? Promise.resolve([])
      : listRigsForCustomer(context.customerId),
    listSessionsForActor(context),
    !isServiceProvider && (isSupervisor || context.role === "customer_billing_admin")
      ? listCustomerDeviceSummaries(context.customerId)
      : Promise.resolve([]),
  ]);
  const rigs = filterRigsForActor(context, rawRigs);
  const scopedSummaries = filterDeviceSummariesForActor(
    context,
    rawDeviceSummaries
  );
  const totalHoursLeft =
    scopedSummaries.reduce(
      (sum, d) => sum + d.summary.totalMinutesRemaining,
      0
    ) / 60;
  const assignedRigName = isSupervisor
    ? (rigs[0]?.rig.rigName ?? "Unassigned")
    : null;
  const pairedRigsCount = rigs.filter((r) => r.rig.status === "paired").length;
  const totalPairedAngles = rigs.reduce((sum, r) => sum + r.devices.length, 0);
  const openSessionsCount = sessions.filter(
    (s) =>
      s.status === "Requested" ||
      s.status === "Accepted" ||
      s.status === "Connecting" ||
      s.status === "Active"
  ).length;

  return (
    <ConsoleShell
      user={context.user}
      customer={context.customer}
      isLocalDev={context.isLocalDev}
      activeRoute="/dashboard"
    >
      <div className="space-y-6">
        <div className="surface-panel p-6 dot-matrix-bg flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              01 // OPERATIONS OVERVIEW
            </div>
            <div className="flex items-center gap-3">
              <CompanyLogo companyName={context.customer.companyName} size="lg" />
              <h1 className="text-2xl font-medium tracking-tight">
                {context.customer.companyName}
              </h1>
            </div>
            <p className="text-xs font-mono-tech text-[var(--ink-secondary)]">
              {isServiceProvider ? "PROVIDER" : "TENANT"}:{" "}
              {context.customer.customerId} · ROLE:{" "}
              {ROLE_LABELS[context.role].toUpperCase()}
              {assignedRigName ? ` · RIG: ${assignedRigName}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              UTC WINDOW {env.AFTER_HOURS_UTC_START}–{env.AFTER_HOURS_UTC_END}
            </span>
          </div>
        </div>

        {/* Backend-driven summary grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="surface-panel p-5 space-y-2">
            <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
              {isServiceProvider
                ? "Provider Scope"
                : isSupervisor
                  ? `Hours Left · ${assignedRigName}`
                  : "Subscription Status"}
            </div>
            <div className="font-mono-tech text-xl uppercase tabular-nums">
              {isServiceProvider
                ? "ALL TENANTS"
                : isSupervisor
                  ? `${totalHoursLeft.toFixed(2)}h`
                  : context.customer.billingStatus}
            </div>
            <div className="text-xs text-[var(--ink-secondary)]">
              {isServiceProvider
                ? "RemoteRig experts support Shell, BP, and all subscribed contractor rigs."
                : isSupervisor
                  ? `${totalPairedAngles} device(s) overseen on ${assignedRigName}`
                  : context.customer.planTier
                    ? `Plan: ${context.customer.planTier}`
                    : `${totalHoursLeft.toFixed(2)}h total remaining across fleet`}
            </div>
          </div>

          <div className="surface-panel p-5 space-y-2">
            <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
              {isServiceProvider
                ? "Connected Contractor Orgs"
                : isSupervisor
                  ? "Assigned Rig & Devices"
                  : "Paired Rigs & Camera Angles"}
            </div>
            <div className="font-mono-tech text-xl tabular-nums">
              {isServiceProvider ? (
                "Shell · BP"
              ) : (
                <>
                  {pairedRigsCount} / {rigs.length}{" "}
                  <span className="text-xs text-[var(--ink-secondary)]">
                    ({totalPairedAngles} glasses/angles)
                  </span>
                </>
              )}
            </div>
            <div className="text-xs text-[var(--ink-secondary)]">
              {isServiceProvider ? (
                "Incoming rig requests across tenants appear in Sessions (Phase 3)."
              ) : (
                <>
                  {rigs.length - pairedRigsCount} unpaired.{" "}
                  <Link
                    href="/rigs"
                    className="underline text-[var(--ink-primary)]"
                  >
                    {context.role === "customer_billing_admin" ||
                    context.role === "platform_admin"
                      ? "Manage Rigs & QR"
                      : "View Rigs & Hours"}
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="surface-panel p-5 space-y-2">
            <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
              Open / Active Sessions
            </div>
            <div className="font-mono-tech text-xl tabular-nums">
              {openSessionsCount}
            </div>
            <div className="text-xs text-[var(--ink-secondary)]">
              {sessions.length} total recorded.{" "}
              <Link
                href="/sessions"
                className="underline text-[var(--ink-primary)]"
              >
                Open Sessions
              </Link>
            </div>
          </div>
        </div>

        {/* Live Rig Fleet Snapshot */}
        {rigs.length > 0 && (
          <div className="surface-panel p-5 space-y-3">
            <div className="flex items-center justify-between hairline-b pb-3">
              <h2 className="text-sm font-medium">Rig Fleet Snapshot</h2>
              <Link
                href="/rigs"
                className="font-mono-tech text-[11px] uppercase underline text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                View All Rigs
              </Link>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {rigs.map(({ rig, devices }) => (
                <div
                  key={rig.rigId}
                  className="py-2.5 flex items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <span className="font-mono-tech font-medium">
                      {rig.rigName}
                    </span>
                    <span className="text-[var(--ink-secondary)] ml-2">
                      {rig.location}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono-tech">
                    <span className="hidden sm:inline text-[var(--ink-secondary)]">
                      {devices.length > 0
                        ? devices.map((d) => d.cameraAngle).join(" · ")
                        : "Unassigned"}
                    </span>
                    <span className="uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
                      {rig.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Integration Readiness */}
        <div className="surface-panel p-5 space-y-4">
          <div className="flex items-center justify-between hairline-b pb-3">
            <h2 className="text-sm font-medium">
              Platform Environment Readiness
            </h2>
            <span className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
              CURRENCY: {env.BILLING_CURRENCY} · GRACE:{" "}
              {env.RECONNECT_GRACE_SECONDS}s
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="surface-panel-alt p-3 space-y-1">
              <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Firebase Auth & Firestore
              </div>
              <div className="font-mono-tech text-xs">
                {readiness.firebaseAdmin.configured &&
                readiness.firebaseClient.configured
                  ? "CONFIGURED"
                  : context.isLocalDev
                    ? "LOCAL DEV ADAPTER"
                    : "MISSING KEYS"}
              </div>
            </div>

            <div className="surface-panel-alt p-3 space-y-1">
              <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                LiveKit Cloud (Phase 3)
              </div>
              <div className="font-mono-tech text-xs">
                {readiness.livekit.configured
                  ? "CONFIGURED"
                  : "PENDING .ENV.LOCAL"}
              </div>
            </div>

            <div className="surface-panel-alt p-3 space-y-1">
              <div className="text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                Stripe Test Mode (Phase 5)
              </div>
              <div className="font-mono-tech text-xs">
                {readiness.stripe.configured
                  ? "CONFIGURED (sk_test_)"
                  : "PENDING .ENV.LOCAL"}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
