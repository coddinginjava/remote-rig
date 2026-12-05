import { apiError, apiOk } from "@/lib/api/response";
import { isLocalDevAdapterActive } from "@/lib/dev/local-store";
import { SESSION_STATUSES } from "@/lib/domain/contracts";
import {
  EnvValidationError,
  getIntegrationReadiness,
  getServerEnv,
} from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const serverEnv = getServerEnv();
    const integrations = getIntegrationReadiness();

    return apiOk({
      service: "remoterig-expert",
      status: "operational",
      timestampUtc: new Date().toISOString(),
      localDevAdapterActive: isLocalDevAdapterActive(),
      billingConfig: {
        currency: serverEnv.BILLING_CURRENCY,
        afterHoursUtcWindow: `${serverEnv.AFTER_HOURS_UTC_START}-${serverEnv.AFTER_HOURS_UTC_END}`,
        reconnectGraceSeconds: serverEnv.RECONNECT_GRACE_SECONDS,
        prepaidCreditExpiryDays: serverEnv.PREPAID_CREDIT_EXPIRY_DAYS,
      },
      sessionStatesCount: SESSION_STATUSES.length,
      integrations,
    });
  } catch (err) {
    if (err instanceof EnvValidationError) {
      return apiError("ENV_CONFIG_INVALID", err.message, 500);
    }
    return apiError("HEALTH_CHECK_FAILED", "Service health check failed.", 500);
  }
}
