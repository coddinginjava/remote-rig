import { BillingConsole } from "@/components/billing-console";
import { ConsoleShell } from "@/components/console-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { requirePageAuth } from "@/lib/auth/server";
import {
  listCreditLedgerForCustomer,
  listCustomerDeviceSummaries,
  listHourTopupRequests,
} from "@/lib/repositories/billing-ledger";
import {
  getStripeIntegrationState,
  getTestClockStatus,
  getUpcomingInvoicePreviewForCustomer,
  listStripeInvoicesForCustomer,
} from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{
    deviceId?: string;
    flow?: string;
    checkout?: string;
    session_id?: string;
    portal?: string;
  }>;
}) {
  const guard = await requirePageAuth("/billing");
  const { context } = guard;

  if (guard.status === "forbidden") {
    return (
      <ConsoleShell
        user={context.user}
        customer={context.customer}
        isLocalDev={context.isLocalDev}
        activeRoute="/billing"
      >
        <ForbiddenView role={context.role} route="/billing" />
      </ConsoleShell>
    );
  }

  const params = await searchParams;
  const stripeState = getStripeIntegrationState();
  const [devices, requests, ledger, invoices, upcomingPreview, testClockStatus] =
    await Promise.all([
      listCustomerDeviceSummaries(context.customerId),
      listHourTopupRequests(context.customerId),
      listCreditLedgerForCustomer(context.customerId),
      listStripeInvoicesForCustomer(
        context.customer.stripeCustomerId,
        context.customerId
      ).catch(() => []),
      getUpcomingInvoicePreviewForCustomer(context.customer).catch(() => null),
      getTestClockStatus(context.customer).catch(() => null),
    ]);

  const initialFlow: "plan" | "credits" =
    params.flow === "credits" ? "credits" : "plan";

  return (
    <ConsoleShell
      user={context.user}
      customer={context.customer}
      isLocalDev={context.isLocalDev}
      activeRoute="/billing"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-2 hairline-b pb-4">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              04 // DEVICE HOURS, CART &amp; INVOICING
            </div>
            <h1 className="text-2xl font-medium tracking-tight mt-1">
              Billing &amp; Hour Wallets
            </h1>
          </div>
          <span className="font-mono-tech text-[11px] uppercase px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            {stripeState.secretConfigured
              ? "STRIPE SANDBOX CONNECTED"
              : "STRIPE KEY MISSING"}
          </span>
        </div>

        <BillingConsole
          initialDevices={devices}
          initialRequests={requests}
          initialLedger={ledger}
          initialInvoices={invoices}
          initialUpcomingPreview={upcomingPreview}
          initialTestClock={testClockStatus}
          initialCustomer={context.customer}
          stripeState={stripeState}
          initialDeviceId={params.deviceId ?? null}
          initialFlow={initialFlow}
          initialCheckoutStatus={params.checkout ?? null}
          initialSessionId={params.session_id ?? null}
          initialPortalReturn={params.portal === "return"}
        />
      </div>
    </ConsoleShell>
  );
}
