import { apiError, apiOk } from "@/lib/api/response";
import {
  canActorAccessRig,
  filterDeviceSummariesForActor,
} from "@/lib/auth/rig-scope";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  listCreditLedgerForCustomer,
  listCustomerDeviceSummaries,
  listHourTopupRequests,
} from "@/lib/repositories/billing-ledger";
import { getStripeIntegrationState } from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "rig_supervisor",
      "platform_admin",
    ]);

    const [rawDevices, rawLedger, rawTopupRequests] = await Promise.all([
      listCustomerDeviceSummaries(ctx.customerId),
      listCreditLedgerForCustomer(ctx.customerId),
      listHourTopupRequests(ctx.customerId),
    ]);

    const devices = filterDeviceSummariesForActor(ctx, rawDevices);
    const allowedDeviceIds = new Set(devices.map((d) => d.device.deviceId));
    const topupRequests = rawTopupRequests.filter((r) =>
      canActorAccessRig(ctx, r.rigId)
    );
    const ledger =
      ctx.role === "rig_supervisor"
        ? rawLedger.filter((entry) => allowedDeviceIds.has(entry.deviceId))
        : rawLedger;

    const totals = devices.reduce(
      (acc, d) => ({
        planMinutesRemaining:
          acc.planMinutesRemaining + d.summary.planMinutesRemaining,
        rolloverMinutesRemaining:
          acc.rolloverMinutesRemaining + d.summary.rolloverMinutesRemaining,
        extraCreditMinutesRemaining:
          acc.extraCreditMinutesRemaining + d.summary.extraCreditMinutesRemaining,
        totalMinutesRemaining:
          acc.totalMinutesRemaining + d.summary.totalMinutesRemaining,
        pendingOverageMinutes:
          acc.pendingOverageMinutes + d.summary.pendingOverageMinutes,
      }),
      {
        planMinutesRemaining: 0,
        rolloverMinutesRemaining: 0,
        extraCreditMinutesRemaining: 0,
        totalMinutesRemaining: 0,
        pendingOverageMinutes: 0,
      }
    );

    return apiOk({
      customer: ctx.customer,
      totals,
      devices,
      topupRequests,
      ledger: ledger.slice(0, 50),
      stripeState: getStripeIntegrationState(),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load billing summary.", 500);
  }
}
