import Stripe from "stripe";
import { buildInvoiceBreakup, type InvoiceBreakupSummary } from "@/lib/billing/invoice-reconciler";
import {
  CREDIT_PACK_CATALOG,
  DEVICE_PLAN_CATALOG,
  resolveCountryTaxRule,
  type BillingAddress,
  type CreditPackTier,
  type Customer,
  type DevicePlanTier,
  type SessionRecord,
  type SyncedInvoiceRecord,
} from "@/lib/domain/contracts";
import { getPublicEnv, getServerEnv } from "@/lib/env";
import {
  grantDeviceHoursBucket,
  listCustomerDeviceSummaries,
  listCustomerSessionsAndSegments,
  listSyncedInvoices,
  markTopupRequestFulfilled,
  rolloverAndRenewDeviceMonthlyPlan,
  updateDeviceSubscriptionState,
  upsertSyncedInvoice,
} from "@/lib/repositories/billing-ledger";
import { getCustomerById, updateCustomerStripeState } from "@/lib/repositories/customers";

export class StripeServiceError extends Error {
  public readonly code:
    | "STRIPE_NOT_CONFIGURED"
    | "INVALID_CHECKOUT_INPUT"
    | "CHECKOUT_UNPAID"
    | "WEBHOOK_SECRET_INVALID"
    | "STRIPE_API_ERROR";
  public readonly status: number;

  constructor(
    code:
      | "STRIPE_NOT_CONFIGURED"
      | "INVALID_CHECKOUT_INPUT"
      | "CHECKOUT_UNPAID"
      | "WEBHOOK_SECRET_INVALID"
      | "STRIPE_API_ERROR",
    message: string,
    status: number
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = "StripeServiceError";
  }
}

let cachedStripeClient: Stripe | null = null;
let cachedKeyUsed: string | null = null;

export function resolveAppOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  const originHeader = req.headers.get("origin");
  if (originHeader && originHeader.startsWith("http")) {
    return originHeader;
  }
  return getPublicEnv().NEXT_PUBLIC_APP_URL;
}

export function getStripeClient(): Stripe {
  const key = getServerEnv().STRIPE_SECRET_KEY.trim();
  if (!key || !key.startsWith("sk_test_")) {
    throw new StripeServiceError(
      "STRIPE_NOT_CONFIGURED",
      "STRIPE_SECRET_KEY (sk_test_...) is not configured in .env.local.",
      503
    );
  }
  if (!cachedStripeClient || cachedKeyUsed !== key) {
    cachedStripeClient = new Stripe(key);
    cachedKeyUsed = key;
  }
  return cachedStripeClient;
}

export function isTestClockFeatureEnabled(): boolean {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY.trim().startsWith("sk_test_")) return false;
  if (env.NODE_ENV !== "production") {
    return (
      env.ENABLE_STRIPE_TEST_CLOCK_CONTROLS === "true" ||
      env.ENABLE_LOCAL_DEV_ADAPTER === "true"
    );
  }
  return env.ENABLE_STRIPE_TEST_CLOCK_CONTROLS === "true";
}

export function getStripeIntegrationState(): {
  secretConfigured: boolean;
  publishableKeyConfigured: boolean;
  webhookSecretValid: boolean;
  webhookSecretHint: string | null;
  testClockControlsEnabled: boolean;
} {
  const serverEnv = getServerEnv();
  const publicEnv = getPublicEnv();
  const webhookRaw = serverEnv.STRIPE_WEBHOOK_SECRET.trim();
  const webhookSecretValid = webhookRaw.startsWith("whsec_");

  let webhookSecretHint: string | null = null;
  if (!webhookRaw) {
    webhookSecretHint =
      "STRIPE_WEBHOOK_SECRET is empty. Checkout return auto-verifies payments via Stripe API; add whsec_... for async subscription renewals.";
  } else if (!webhookSecretValid) {
    webhookSecretHint =
      "STRIPE_WEBHOOK_SECRET currently starts with a non-webhook prefix (expected whsec_... from Stripe CLI/Dashboard). Checkout return verification still works automatically.";
  }

  return {
    secretConfigured: serverEnv.STRIPE_SECRET_KEY.trim().startsWith("sk_test_"),
    publishableKeyConfigured: publicEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
      .trim()
      .startsWith("pk_test_"),
    webhookSecretValid,
    webhookSecretHint,
    testClockControlsEnabled: isTestClockFeatureEnabled(),
  };
}

export async function ensureStripeCustomerForTenant(params: {
  customer: Customer;
  email?: string;
  billingAddress?: BillingAddress;
}): Promise<{
  stripeCustomerId: string;
  stripeTestClockId: string | null;
  testClockFrozenTime: number | null;
  billingAddress: BillingAddress | null;
}> {
  const stripe = getStripeClient();
  let stripeCustomerId = params.customer.stripeCustomerId;
  let stripeTestClockId = params.customer.stripeTestClockId ?? null;
  let testClockFrozenTime = params.customer.testClockFrozenTime ?? null;
  let existingStripeCustomer: Stripe.Customer | null = null;

  if (stripeCustomerId) {
    try {
      const retrieved = await stripe.customers.retrieve(stripeCustomerId);
      if (!("deleted" in retrieved) || !retrieved.deleted) {
        existingStripeCustomer = retrieved;
        if (retrieved.test_clock) {
          stripeTestClockId =
            typeof retrieved.test_clock === "string"
              ? retrieved.test_clock
              : retrieved.test_clock.id;
        }
      } else {
        stripeCustomerId = null;
      }
    } catch {
      stripeCustomerId = null;
    }
  }

  // Re-bind to a dedicated Stripe Test Clock Customer when test clock mode is active and existing customer has no active subs
  if (
    isTestClockFeatureEnabled() &&
    existingStripeCustomer &&
    !stripeTestClockId
  ) {
    const activeSubs = await stripe.subscriptions.list({
      customer: existingStripeCustomer.id,
      status: "active",
      limit: 1,
    });
    if (activeSubs.data.length === 0) {
      stripeCustomerId = null;
      existingStripeCustomer = null;
    }
  }

  const effectiveAddress = params.billingAddress ?? params.customer.billingAddress ?? null;

  if (!stripeCustomerId || !existingStripeCustomer) {
    if (isTestClockFeatureEnabled()) {
      const frozenTime = Math.floor(Date.now() / 1000);
      const clock = await stripe.testHelpers.testClocks.create({
        frozen_time: frozenTime,
        name: `RemoteRig · ${params.customer.companyName}`,
      });
      stripeTestClockId = clock.id;
      testClockFrozenTime = clock.frozen_time;
    }

    const created = await stripe.customers.create({
      name: effectiveAddress?.name ?? params.customer.companyName,
      ...(stripeTestClockId ? { test_clock: stripeTestClockId } : {}),
      ...(params.email ? { email: params.email } : {}),
      ...(effectiveAddress
        ? {
            address: {
              line1: effectiveAddress.line1,
              city: effectiveAddress.city,
              state: effectiveAddress.state || undefined,
              postal_code: effectiveAddress.postalCode,
              country: effectiveAddress.country.toUpperCase(),
            },
          }
        : {}),
      metadata: {
        customerId: params.customer.customerId,
        companyName: params.customer.companyName,
      },
    });
    stripeCustomerId = created.id;
    existingStripeCustomer = created;
  } else if (params.billingAddress) {
    existingStripeCustomer = await stripe.customers.update(stripeCustomerId, {
      name: params.billingAddress.name,
      address: {
        line1: params.billingAddress.line1,
        city: params.billingAddress.city,
        state: params.billingAddress.state || undefined,
        postal_code: params.billingAddress.postalCode,
        country: params.billingAddress.country.toUpperCase(),
      },
    });
  }

  const resolvedAddress: BillingAddress | null =
    params.billingAddress ??
    params.customer.billingAddress ??
    (existingStripeCustomer.address?.country &&
    existingStripeCustomer.address.line1 &&
    existingStripeCustomer.address.city &&
    existingStripeCustomer.address.postal_code
      ? {
          name:
            existingStripeCustomer.name || params.customer.companyName,
          line1: existingStripeCustomer.address.line1,
          city: existingStripeCustomer.address.city,
          state: existingStripeCustomer.address.state ?? "",
          postalCode: existingStripeCustomer.address.postal_code,
          country: existingStripeCustomer.address.country,
        }
      : null);

  await updateCustomerStripeState(params.customer.customerId, {
    stripeCustomerId,
    stripeTestClockId,
    testClockFrozenTime,
    ...(resolvedAddress
      ? {
          billingAddress: resolvedAddress,
          country: resolveCountryTaxRule(resolvedAddress.country).countryName,
        }
      : {}),
  });

  return {
    stripeCustomerId,
    stripeTestClockId,
    testClockFrozenTime,
    billingAddress: resolvedAddress,
  };
}

const priceCache = new Map<string, string>();

async function ensureDevicePlanPriceId(planTier: DevicePlanTier): Promise<string> {
  const plan = DEVICE_PLAN_CATALOG[planTier];
  const lookupKey = `rr_plan_${planTier}_${plan.currency.toLowerCase()}`;
  const cached = priceCache.get(lookupKey);
  if (cached) return cached;

  const stripe = getStripeClient();
  const list = await stripe.prices.list({
    lookup_keys: [lookupKey],
    active: true,
    limit: 1,
  });
  if (list.data[0]) {
    priceCache.set(lookupKey, list.data[0].id);
    return list.data[0].id;
  }

  const product = await stripe.products.create({
    name: `RemoteRig Per-Device Plan — ${plan.name}`,
    metadata: { kind: "device_plan", planTier },
  });

  const price = await stripe.prices.create({
    product: product.id,
    currency: plan.currency.toLowerCase(),
    unit_amount: plan.monthlyPriceCents,
    recurring: { interval: "month" },
    lookup_key: lookupKey,
    metadata: { kind: "device_plan", planTier },
  });

  priceCache.set(lookupKey, price.id);
  return price.id;
}

async function ensureCreditPackPriceId(creditTier: CreditPackTier): Promise<string> {
  const pack = CREDIT_PACK_CATALOG[creditTier];
  const lookupKey = `rr_credit_${creditTier}_${pack.currency.toLowerCase()}`;
  const cached = priceCache.get(lookupKey);
  if (cached) return cached;

  const stripe = getStripeClient();
  const list = await stripe.prices.list({
    lookup_keys: [lookupKey],
    active: true,
    limit: 1,
  });
  if (list.data[0]) {
    priceCache.set(lookupKey, list.data[0].id);
    return list.data[0].id;
  }

  const product = await stripe.products.create({
    name: `RemoteRig Extra Credits — ${pack.name}`,
    metadata: { kind: "credit_pack", creditTier },
  });

  const price = await stripe.prices.create({
    product: product.id,
    currency: pack.currency.toLowerCase(),
    unit_amount: pack.priceCents,
    lookup_key: lookupKey,
    metadata: { kind: "credit_pack", creditTier },
  });

  priceCache.set(lookupKey, price.id);
  return price.id;
}

async function ensureOverageMeteredPriceId(): Promise<string> {
  const env = getServerEnv();
  const eventName = env.STRIPE_METER_STANDARD_EVENT || "standard_expert_minute";
  const lookupKey = `rr_overage_${eventName}_${env.BILLING_CURRENCY.toLowerCase()}`;
  const cached = priceCache.get(lookupKey);
  if (cached) return cached;

  const stripe = getStripeClient();
  const existingPrices = await stripe.prices.list({
    lookup_keys: [lookupKey],
    active: true,
    limit: 1,
  });
  if (existingPrices.data[0]) {
    priceCache.set(lookupKey, existingPrices.data[0].id);
    return existingPrices.data[0].id;
  }

  const meters = await stripe.billing.meters.list({ status: "active", limit: 100 });
  let meter = meters.data.find((m) => m.event_name === eventName);
  if (!meter) {
    meter = await stripe.billing.meters.create({
      display_name: "RemoteRig Overage Expert Minutes",
      event_name: eventName,
      default_aggregation: { formula: "sum" },
      customer_mapping: {
        type: "by_id",
        event_payload_key: "stripe_customer_id",
      },
      value_settings: {
        event_payload_key: "value",
      },
    });
  }

  const product = await stripe.products.create({
    name: "RemoteRig Overage Support Minute",
    metadata: { kind: "overage_metered", eventName },
  });

  const price = await stripe.prices.create({
    product: product.id,
    currency: env.BILLING_CURRENCY.toLowerCase(),
    unit_amount: DEVICE_PLAN_CATALOG.pack_10h.standardRatePerMinuteCents,
    recurring: {
      interval: "month",
      usage_type: "metered",
      meter: meter.id,
    },
    lookup_key: lookupKey,
    metadata: { kind: "overage_metered", eventName },
  });

  priceCache.set(lookupKey, price.id);
  return price.id;
}

const taxRateCache = new Map<string, string>();

async function ensureCountryTaxRateId(countryInput: string): Promise<string> {
  const rule = resolveCountryTaxRule(countryInput);
  const cacheKey = `${rule.countryCode}_${rule.percentage}`;
  const cached = taxRateCache.get(cacheKey);
  if (cached) return cached;

  const stripe = getStripeClient();
  const existing = await stripe.taxRates.list({ active: true, limit: 100 });
  const match = existing.data.find(
    (tr) =>
      tr.country === rule.countryCode &&
      tr.percentage === rule.percentage &&
      tr.inclusive === false &&
      tr.display_name === rule.taxLabel
  );
  if (match) {
    taxRateCache.set(cacheKey, match.id);
    return match.id;
  }

  const created = await stripe.taxRates.create({
    display_name: rule.taxLabel,
    description: `${rule.countryName} statutory tax (${rule.percentage}%)`,
    country: rule.countryCode,
    percentage: rule.percentage,
    inclusive: false,
  });
  taxRateCache.set(cacheKey, created.id);
  return created.id;
}

export async function createPlanCheckoutSession(params: {
  customer: Customer;
  actorEmail: string;
  deviceId: string;
  rigId: string;
  rigName: string;
  cameraAngle: string;
  planTier: DevicePlanTier;
  billingAddress?: BillingAddress;
  origin: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const stripe = getStripeClient();
  const { stripeCustomerId, billingAddress } = await ensureStripeCustomerForTenant({
    customer: params.customer,
    email: params.actorEmail,
    billingAddress: params.billingAddress,
  });

  const taxCountry =
    billingAddress?.country ||
    resolveCountryTaxRule(params.customer.country).countryCode;

  const [planPriceId, overagePriceId, taxRateId] = await Promise.all([
    ensureDevicePlanPriceId(params.planTier),
    ensureOverageMeteredPriceId(),
    ensureCountryTaxRateId(taxCountry),
  ]);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: stripeCustomerId,
    customer_update: {
      address: "auto",
      name: "auto",
    },
    billing_address_collection: billingAddress ? "auto" : "required",
    tax_id_collection: { enabled: true },
    line_items: [
      {
        price: planPriceId,
        quantity: 1,
        tax_rates: [taxRateId],
      },
      {
        price: overagePriceId,
        tax_rates: [taxRateId],
      },
    ],
    metadata: {
      kind: "device_plan",
      customerId: params.customer.customerId,
      deviceId: params.deviceId,
      rigId: params.rigId,
      planTier: params.planTier,
      taxCountry,
    },
    subscription_data: {
      description: `${params.rigName} · ${params.cameraAngle} (${DEVICE_PLAN_CATALOG[params.planTier].name})`,
      metadata: {
        customerId: params.customer.customerId,
        deviceId: params.deviceId,
        rigId: params.rigId,
        planTier: params.planTier,
      },
    },
    success_url: `${params.origin}/billing?checkout=success&deviceId=${encodeURIComponent(params.deviceId)}&flow=plan&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${params.origin}/billing?checkout=cancelled&deviceId=${encodeURIComponent(params.deviceId)}&flow=plan`,
  });

  if (!session.url) {
    throw new StripeServiceError(
      "STRIPE_API_ERROR",
      "Stripe Checkout session did not return a redirect URL.",
      502
    );
  }

  return { checkoutUrl: session.url, sessionId: session.id };
}

export async function createCreditsCheckoutSession(params: {
  customer: Customer;
  actorEmail: string;
  deviceId: string;
  rigName: string;
  cameraAngle: string;
  items: Array<{ tier: CreditPackTier; quantity: number }>;
  topupRequestId?: string;
  billingAddress?: BillingAddress;
  origin: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const stripe = getStripeClient();
  const { stripeCustomerId, billingAddress } = await ensureStripeCustomerForTenant({
    customer: params.customer,
    email: params.actorEmail,
    billingAddress: params.billingAddress,
  });

  const taxCountry =
    billingAddress?.country ||
    resolveCountryTaxRule(params.customer.country).countryCode;

  const [taxRateId, itemPricePairs] = await Promise.all([
    ensureCountryTaxRateId(taxCountry),
    Promise.all(
      params.items.map(async (item) => ({
        item,
        priceId: await ensureCreditPackPriceId(item.tier),
      }))
    ),
  ]);

  const totalMinutes = params.items.reduce(
    (sum, item) => sum + CREDIT_PACK_CATALOG[item.tier].minutes * item.quantity,
    0
  );

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: stripeCustomerId,
    customer_update: {
      address: "auto",
      name: "auto",
    },
    billing_address_collection: billingAddress ? "auto" : "required",
    tax_id_collection: { enabled: true },
    invoice_creation: {
      enabled: true,
      invoice_data: {
        description: `Extra Credit Hours for ${params.rigName} · ${params.cameraAngle}`,
        metadata: {
          customerId: params.customer.customerId,
          deviceId: params.deviceId,
          ...(params.topupRequestId
            ? { topupRequestId: params.topupRequestId }
            : {}),
        },
      },
    },
    line_items: itemPricePairs.map(({ item, priceId }) => ({
      price: priceId,
      quantity: item.quantity,
      tax_rates: [taxRateId],
    })),
    metadata: {
      kind: "credit_cart",
      customerId: params.customer.customerId,
      deviceId: params.deviceId,
      topupRequestId: params.topupRequestId ?? "",
      cartJson: JSON.stringify(params.items),
      totalMinutes: String(totalMinutes),
      taxCountry,
    },
    success_url: `${params.origin}/billing?checkout=success&deviceId=${encodeURIComponent(params.deviceId)}&flow=credits&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${params.origin}/billing?checkout=cancelled&deviceId=${encodeURIComponent(params.deviceId)}&flow=credits`,
  });

  if (!session.url) {
    throw new StripeServiceError(
      "STRIPE_API_ERROR",
      "Stripe Checkout session did not return a redirect URL.",
      502
    );
  }

  return { checkoutUrl: session.url, sessionId: session.id };
}

export async function fulfillCheckoutSession(
  session: Stripe.Checkout.Session
): Promise<{
  kind: "device_plan" | "credit_cart";
  deviceId: string;
  grantedMinutes: number;
}> {
  const meta = session.metadata ?? {};
  const kind = meta.kind as "device_plan" | "credit_cart" | undefined;
  const customerId = meta.customerId;
  const deviceId = meta.deviceId;

  if (!kind || !customerId || !deviceId) {
    throw new StripeServiceError(
      "INVALID_CHECKOUT_INPUT",
      "Checkout session is missing RemoteRig metadata.",
      400
    );
  }

  // Persist customer billing address & collected Business Tax ID returned from Stripe Checkout
  const detailsAddr = session.customer_details?.address;
  const detailsName = session.customer_details?.name;
  const collectedTaxId = session.customer_details?.tax_ids?.[0];
  if (
    (detailsAddr?.country && detailsAddr.line1 && detailsAddr.city && detailsAddr.postal_code) ||
    collectedTaxId
  ) {
    await updateCustomerStripeState(customerId, {
      stripeCustomerId:
        typeof session.customer === "string"
          ? session.customer
          : session.customer?.id,
      ...(collectedTaxId
        ? {
            taxIdType: collectedTaxId.type,
            taxIdValue: collectedTaxId.value,
          }
        : {}),
      ...(detailsAddr?.country &&
      detailsAddr.line1 &&
      detailsAddr.city &&
      detailsAddr.postal_code
        ? {
            billingAddress: {
              name: detailsName || "Billing Contact",
              line1: detailsAddr.line1,
              city: detailsAddr.city,
              state: detailsAddr.state ?? "",
              postalCode: detailsAddr.postal_code,
              country: detailsAddr.country,
            },
            country: resolveCountryTaxRule(detailsAddr.country).countryName,
          }
        : {}),
    });
  }

  // Sync Checkout's generated invoice if present
  if (session.invoice) {
    try {
      const stripe = getStripeClient();
      const invId =
        typeof session.invoice === "string"
          ? session.invoice
          : session.invoice.id;
      const invObj = await stripe.invoices.retrieve(invId);
      await syncStripeInvoiceRecord(invObj, customerId);
    } catch {
      // Non-fatal
    }
  }

  if (kind === "device_plan") {
    const planTier = meta.planTier as DevicePlanTier;
    const plan = DEVICE_PLAN_CATALOG[planTier];
    const subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id;

    const cycleEndIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await grantDeviceHoursBucket({
      customerId,
      deviceId,
      source: "plan_monthly",
      minutes: plan.includedMinutes,
      amountCents: session.amount_total ?? plan.monthlyPriceCents,
      currency: (session.currency ?? plan.currency).toUpperCase(),
      expiresAt: cycleEndIso,
      referenceId: session.id,
      note: `Stripe Checkout · ${plan.name}`,
      planTier,
      subscriptionStatus: "active",
      stripeSubscriptionId: subscriptionId,
    });

    await updateCustomerStripeState(customerId, {
      billingStatus: "active",
    });

    return {
      kind,
      deviceId,
      grantedMinutes: plan.includedMinutes,
    };
  }

  // Extra Credit Mix-and-Match Cart
  const items = JSON.parse(meta.cartJson || "[]") as Array<{
    tier: CreditPackTier;
    quantity: number;
  }>;
  const totalMinutes = items.reduce(
    (sum, item) => sum + CREDIT_PACK_CATALOG[item.tier].minutes * item.quantity,
    0
  );
  const summaryText = items
    .map((i) => `${i.quantity}x ${CREDIT_PACK_CATALOG[i.tier].hours}h`)
    .join(" + ");

  await grantDeviceHoursBucket({
    customerId,
    deviceId,
    source: "extra_credit",
    minutes: totalMinutes,
    amountCents: session.amount_total ?? 0,
    currency: (session.currency ?? "USD").toUpperCase(),
    expiresAt: null,
    referenceId: session.id,
    note: `Stripe Checkout · Credits (${summaryText})`,
  });

  if (meta.topupRequestId) {
    await markTopupRequestFulfilled(customerId, meta.topupRequestId);
  }

  return {
    kind: "credit_cart",
    deviceId,
    grantedMinutes: totalMinutes,
  };
}

export async function verifyAndFulfillCheckoutSessionId(params: {
  sessionId: string;
  expectedCustomerId: string;
}): Promise<{
  kind: "device_plan" | "credit_cart";
  deviceId: string;
  grantedMinutes: number;
}> {
  const stripe = getStripeClient();
  const session = await stripe.checkout.sessions.retrieve(params.sessionId, {
    expand: ["subscription"],
  });

  if (session.metadata?.customerId !== params.expectedCustomerId) {
    throw new StripeServiceError(
      "INVALID_CHECKOUT_INPUT",
      "Checkout session belongs to a different organization.",
      403
    );
  }
  if (session.payment_status !== "paid" && session.status !== "complete") {
    throw new StripeServiceError(
      "CHECKOUT_UNPAID",
      "Checkout payment has not completed yet.",
      409
    );
  }

  return fulfillCheckoutSession(session);
}

export async function syncStripeInvoiceRecord(
  invoice: Stripe.Invoice,
  explicitCustomerId?: string,
  failedReason?: string | null
): Promise<SyncedInvoiceRecord | null> {
  const parentSub = invoice.parent?.subscription_details;
  const meta = parentSub?.metadata ?? invoice.metadata ?? {};
  const customerId = explicitCustomerId || meta.customerId;
  const stripeCustomerId =
    typeof invoice.customer === "string"
      ? invoice.customer
      : invoice.customer?.id ?? "";
  if (!customerId) return null;

  const periodStartSec = invoice.lines.data[0]?.period?.start ?? invoice.period_start ?? invoice.created;
  const periodEndSec = invoice.lines.data[0]?.period?.end ?? invoice.period_end ?? invoice.created;
  const taxCents = (invoice.total_taxes ?? []).reduce(
    (sum, t) => sum + (t.amount ?? 0),
    0
  );
  const taxIdValue =
    invoice.customer_tax_ids?.[0]?.value ?? null;

  const record: SyncedInvoiceRecord = {
    invoiceId: invoice.id,
    customerId,
    stripeCustomerId,
    number: invoice.number ?? null,
    status: invoice.status ?? null,
    billingReason: invoice.billing_reason ?? null,
    currency: (invoice.currency ?? "usd").toUpperCase(),
    subtotalCents: invoice.subtotal ?? 0,
    taxCents,
    totalCents: invoice.total ?? 0,
    periodStartIso: new Date(periodStartSec * 1000).toISOString(),
    periodEndIso: new Date(periodEndSec * 1000).toISOString(),
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
    invoicePdf: invoice.invoice_pdf ?? null,
    description: invoice.description ?? invoice.lines.data[0]?.description ?? null,
    taxIdValue,
    countryCode: invoice.customer_address?.country ?? null,
    paidAt:
      invoice.status === "paid"
        ? new Date((invoice.status_transitions?.paid_at ?? invoice.created) * 1000).toISOString()
        : null,
    failedReason: failedReason ?? null,
    createdAt: new Date(invoice.created * 1000).toISOString(),
  };

  await upsertSyncedInvoice(record);
  return record;
}

export async function handleStripeInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
  await syncStripeInvoiceRecord(invoice);
  if (invoice.billing_reason !== "subscription_cycle") {
    return;
  }
  const parentSub = invoice.parent?.subscription_details;
  const meta = parentSub?.metadata ?? invoice.metadata ?? {};
  const customerId = meta.customerId;
  const deviceId = meta.deviceId;
  const planTier = meta.planTier as DevicePlanTier | undefined;
  if (!customerId || !deviceId || !planTier) return;

  const periodEndSec = invoice.lines.data[0]?.period?.end;
  const periodEndIso = periodEndSec
    ? new Date(periodEndSec * 1000).toISOString()
    : new Date(Date.now() + 30 * 86_400_000).toISOString();

  await rolloverAndRenewDeviceMonthlyPlan({
    customerId,
    deviceId,
    planTier,
    invoiceId: invoice.id,
    amountCents: invoice.amount_paid ?? 0,
    currency: (invoice.currency ?? "usd").toUpperCase(),
    monthlyPeriodEndIso: periodEndIso,
    rolloverExpiryDays: getServerEnv().PREPAID_CREDIT_EXPIRY_DAYS,
  });
}

export async function handleStripeSubscriptionUpdated(
  subscription: Stripe.Subscription
): Promise<void> {
  const meta = subscription.metadata ?? {};
  if (!meta.customerId || !meta.deviceId) return;
  const mappedStatus: Customer["billingStatus"] =
    subscription.status === "active"
      ? "active"
      : subscription.status === "trialing"
        ? "trialing"
        : subscription.status === "past_due"
          ? "past_due"
          : "canceled";

  await updateDeviceSubscriptionState(meta.customerId, meta.deviceId, {
    stripeSubscriptionId: subscription.id,
    subscriptionStatus: mappedStatus,
  });
}

export async function reportSessionOverageToStripeMeters(
  session: SessionRecord
): Promise<void> {
  if (session.overageMinutes <= 0) return;
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY.trim().startsWith("sk_test_")) return;

  const customer = await getCustomerById(session.customerId);
  if (!customer?.stripeCustomerId) return;

  const stripe = getStripeClient();
  const eventName = env.STRIPE_METER_STANDARD_EVENT || "standard_expert_minute";

  await stripe.billing.meterEvents.create({
    event_name: eventName,
    identifier: `rr_overage_${session.sessionId}`,
    payload: {
      stripe_customer_id: customer.stripeCustomerId,
      value: String(session.overageMinutes),
    },
  });
}

export interface StripeInvoiceView {
  id: string;
  number: string | null;
  status: string | null;
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
  createdAt: string;
  description: string | null;
}

export async function listStripeInvoicesForCustomer(
  stripeCustomerId: string | null,
  customerId?: string
): Promise<StripeInvoiceView[]> {
  if (!stripeCustomerId) {
    return customerId
      ? (await listSyncedInvoices(customerId)).map((rec) => ({
          id: rec.invoiceId,
          number: rec.number,
          status: rec.status,
          currency: rec.currency,
          subtotalCents: rec.subtotalCents,
          taxCents: rec.taxCents,
          totalCents: rec.totalCents,
          hostedInvoiceUrl: rec.hostedInvoiceUrl,
          invoicePdf: rec.invoicePdf,
          createdAt: rec.createdAt,
          description: rec.description,
        }))
      : [];
  }
  const state = getStripeIntegrationState();
  if (!state.secretConfigured) return [];

  const stripe = getStripeClient();
  const list = await stripe.invoices.list({
    customer: stripeCustomerId,
    limit: 20,
  });

  if (customerId) {
    await Promise.all(
      list.data.map((inv) => syncStripeInvoiceRecord(inv, customerId).catch(() => null))
    );
  }

  return list.data.map((inv) => {
    const taxCents = (inv.total_taxes ?? []).reduce(
      (sum, t) => sum + (t.amount ?? 0),
      0
    );
    return {
      id: inv.id,
      number: inv.number ?? null,
      status: inv.status ?? null,
      currency: (inv.currency ?? "usd").toUpperCase(),
      subtotalCents: inv.subtotal ?? 0,
      taxCents,
      totalCents: inv.total ?? 0,
      hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
      invoicePdf: inv.invoice_pdf ?? null,
      createdAt: new Date(inv.created * 1000).toISOString(),
      description: inv.description ?? inv.lines.data[0]?.description ?? null,
    };
  });
}

export async function getUpcomingInvoicePreviewForCustomer(
  customer: Customer
): Promise<{
  stripePreviewAvailable: boolean;
  stripeLineItems: Array<{ description: string; amountCents: number }>;
  breakup: InvoiceBreakupSummary;
}> {
  const [devices, { sessions, segments }] = await Promise.all([
    listCustomerDeviceSummaries(customer.customerId),
    listCustomerSessionsAndSegments(customer.customerId),
  ]);

  const nowMs = Date.now();
  let periodStartIso = new Date(nowMs - 30 * 86_400_000).toISOString();
  let periodEndIso = new Date(nowMs + 30 * 86_400_000).toISOString();
  let stripePreviewAvailable = false;
  let stripeBaseSubtotalCents: number | null = null;
  let stripeTaxCents: number | null = null;
  let stripeTotalCents: number | null = null;
  const stripeLineItems: Array<{ description: string; amountCents: number }> = [];

  const state = getStripeIntegrationState();
  if (state.secretConfigured && customer.stripeCustomerId) {
    try {
      const stripe = getStripeClient();
      const preview = await stripe.invoices.createPreview({
        customer: customer.stripeCustomerId,
      });
      stripePreviewAvailable = true;
      stripeBaseSubtotalCents = preview.subtotal ?? null;
      stripeTaxCents = (preview.total_taxes ?? []).reduce(
        (sum, t) => sum + (t.amount ?? 0),
        0
      );
      stripeTotalCents = preview.total ?? null;
      const pStart = preview.lines.data[0]?.period?.start ?? preview.period_start;
      const pEnd = preview.lines.data[0]?.period?.end ?? preview.period_end;
      if (pStart) periodStartIso = new Date(pStart * 1000).toISOString();
      if (pEnd) periodEndIso = new Date(pEnd * 1000).toISOString();
      for (const line of preview.lines.data) {
        stripeLineItems.push({
          description: line.description || "Subscription Item",
          amountCents: line.amount ?? 0,
        });
      }
    } catch {
      // No active recurring subscription on Stripe Customer yet; fall back cleanly to local calculation
    }
  }

  const country = customer.billingAddress?.country || customer.country;
  const breakup = buildInvoiceBreakup({
    isUpcomingPreview: true,
    periodStartIso,
    periodEndIso,
    currency: getServerEnv().BILLING_CURRENCY,
    customerCountry: country,
    taxIdValue: customer.taxIdValue ?? null,
    stripeBaseSubtotalCents,
    stripeTaxCents,
    stripeTotalCents,
    devices,
    sessions,
    segments,
  });

  return { stripePreviewAvailable, stripeLineItems, breakup };
}

export async function getItemizedInvoiceDetail(params: {
  customer: Customer;
  invoiceId: string;
}): Promise<{
  invoice: StripeInvoiceView;
  stripeLineItems: Array<{ description: string; amountCents: number }>;
  breakup: InvoiceBreakupSummary;
} | null> {
  const [devices, { sessions, segments }] = await Promise.all([
    listCustomerDeviceSummaries(params.customer.customerId),
    listCustomerSessionsAndSegments(params.customer.customerId),
  ]);

  let invoiceView: StripeInvoiceView | null = null;
  let periodStartIso = new Date(Date.now() - 30 * 86_400_000).toISOString();
  let periodEndIso = new Date().toISOString();
  let country = params.customer.billingAddress?.country || params.customer.country;
  let taxIdValue = params.customer.taxIdValue ?? null;
  const stripeLineItems: Array<{ description: string; amountCents: number }> = [];

  if (getStripeIntegrationState().secretConfigured) {
    try {
      const stripe = getStripeClient();
      const inv = await stripe.invoices.retrieve(params.invoiceId);
      const invCustId =
        typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
      if (
        invCustId &&
        params.customer.stripeCustomerId &&
        invCustId !== params.customer.stripeCustomerId
      ) {
        return null;
      }
      const taxCents = (inv.total_taxes ?? []).reduce(
        (sum, t) => sum + (t.amount ?? 0),
        0
      );
      invoiceView = {
        id: inv.id,
        number: inv.number ?? null,
        status: inv.status ?? null,
        currency: (inv.currency ?? "usd").toUpperCase(),
        subtotalCents: inv.subtotal ?? 0,
        taxCents,
        totalCents: inv.total ?? 0,
        hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
        invoicePdf: inv.invoice_pdf ?? null,
        createdAt: new Date(inv.created * 1000).toISOString(),
        description: inv.description ?? inv.lines.data[0]?.description ?? null,
      };
      const pStart = inv.lines.data[0]?.period?.start ?? inv.period_start ?? inv.created;
      const pEnd = inv.lines.data[0]?.period?.end ?? inv.period_end ?? inv.created;
      periodStartIso = new Date(pStart * 1000).toISOString();
      periodEndIso = new Date(pEnd * 1000).toISOString();
      if (inv.customer_address?.country) country = inv.customer_address.country;
      if (inv.customer_tax_ids?.[0]?.value) taxIdValue = inv.customer_tax_ids[0].value;
      for (const line of inv.lines.data) {
        stripeLineItems.push({
          description: line.description || "Invoice Line",
          amountCents: line.amount ?? 0,
        });
      }
      await syncStripeInvoiceRecord(inv, params.customer.customerId).catch(() => null);
    } catch {
      invoiceView = null;
    }
  }

  if (!invoiceView) return null;

  const breakup = buildInvoiceBreakup({
    isUpcomingPreview: false,
    periodStartIso,
    periodEndIso,
    currency: invoiceView.currency,
    customerCountry: country,
    taxIdValue,
    stripeBaseSubtotalCents: invoiceView.subtotalCents,
    stripeTaxCents: invoiceView.taxCents,
    stripeTotalCents: invoiceView.totalCents,
    devices,
    sessions,
    segments,
  });

  return { invoice: invoiceView, stripeLineItems, breakup };
}

export async function createBillingPortalSession(params: {
  customer: Customer;
  actorEmail: string;
  returnUrl: string;
}): Promise<{ portalUrl: string }> {
  const stripe = getStripeClient();
  const { stripeCustomerId } = await ensureStripeCustomerForTenant({
    customer: params.customer,
    email: params.actorEmail,
  });

  const configs = await stripe.billingPortal.configurations.list({
    active: true,
    limit: 1,
  });
  let configId = configs.data[0]?.id;
  if (!configId) {
    const createdConfig = await stripe.billingPortal.configurations.create({
      business_profile: {
        headline: "RemoteRig Expert · Billing, Tax IDs & Invoices",
      },
      features: {
        customer_update: {
          enabled: true,
          allowed_updates: ["address", "tax_id", "name", "email"],
        },
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
      },
    });
    configId = createdConfig.id;
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: stripeCustomerId,
    configuration: configId,
    return_url: params.returnUrl,
  });

  return { portalUrl: portalSession.url };
}

export async function syncCustomerTaxIdsFromStripe(
  customer: Customer
): Promise<{ taxIdType: string | null; taxIdValue: string | null }> {
  if (!customer.stripeCustomerId || !getStripeIntegrationState().secretConfigured) {
    return {
      taxIdType: customer.taxIdType ?? null,
      taxIdValue: customer.taxIdValue ?? null,
    };
  }
  const stripe = getStripeClient();
  const taxIds = await stripe.customers.listTaxIds(customer.stripeCustomerId, {
    limit: 5,
  });
  const first = taxIds.data[0];
  await updateCustomerStripeState(customer.customerId, {
    taxIdType: first?.type ?? null,
    taxIdValue: first?.value ?? null,
  });
  return {
    taxIdType: first?.type ?? null,
    taxIdValue: first?.value ?? null,
  };
}

export async function getTestClockStatus(customer: Customer): Promise<{
  enabled: boolean;
  stripeTestClockId: string | null;
  frozenTime: number | null;
  frozenTimeIso: string | null;
  status: string | null;
}> {
  const enabled = isTestClockFeatureEnabled();
  if (!enabled || !customer.stripeTestClockId || !getStripeIntegrationState().secretConfigured) {
    return {
      enabled,
      stripeTestClockId: customer.stripeTestClockId ?? null,
      frozenTime: customer.testClockFrozenTime ?? null,
      frozenTimeIso: customer.testClockFrozenTime
        ? new Date(customer.testClockFrozenTime * 1000).toISOString()
        : null,
      status: null,
    };
  }
  const stripe = getStripeClient();
  try {
    const clock = await stripe.testHelpers.testClocks.retrieve(
      customer.stripeTestClockId
    );
    return {
      enabled,
      stripeTestClockId: clock.id,
      frozenTime: clock.frozen_time,
      frozenTimeIso: new Date(clock.frozen_time * 1000).toISOString(),
      status: clock.status,
    };
  } catch {
    return {
      enabled,
      stripeTestClockId: customer.stripeTestClockId,
      frozenTime: customer.testClockFrozenTime ?? null,
      frozenTimeIso: customer.testClockFrozenTime
        ? new Date(customer.testClockFrozenTime * 1000).toISOString()
        : null,
      status: null,
    };
  }
}

export async function rebindCustomerToTestClock(params: {
  customer: Customer;
  actorEmail: string;
}): Promise<{
  stripeCustomerId: string;
  stripeTestClockId: string;
  testClockFrozenTime: number;
}> {
  if (!isTestClockFeatureEnabled()) {
    throw new StripeServiceError(
      "STRIPE_NOT_CONFIGURED",
      "Test Clock controls are disabled in production.",
      403
    );
  }
  const stripe = getStripeClient();
  const frozenTime = Math.floor(Date.now() / 1000);
  const clock = await stripe.testHelpers.testClocks.create({
    frozen_time: frozenTime,
    name: `RemoteRig · ${params.customer.companyName}`,
  });

  const addr = params.customer.billingAddress;
  const newStripeCust = await stripe.customers.create({
    test_clock: clock.id,
    name: addr?.name ?? params.customer.companyName,
    ...(params.actorEmail ? { email: params.actorEmail } : {}),
    ...(addr
      ? {
          address: {
            line1: addr.line1,
            city: addr.city,
            state: addr.state || undefined,
            postal_code: addr.postalCode,
            country: addr.country.toUpperCase(),
          },
        }
      : {}),
    metadata: {
      customerId: params.customer.customerId,
      companyName: params.customer.companyName,
    },
  });

  // Attach Stripe test card payment method so simulated cycle renewals auto-charge cleanly
  const pm = await stripe.paymentMethods.create({
    type: "card",
    card: { token: "tok_visa" },
  });
  await stripe.paymentMethods.attach(pm.id, { customer: newStripeCust.id });
  await stripe.customers.update(newStripeCust.id, {
    invoice_settings: { default_payment_method: pm.id },
  });

  // Migrate any existing device plans onto subscriptions under the new test-clocked Stripe Customer
  const devices = await listCustomerDeviceSummaries(params.customer.customerId);
  const taxCountry =
    addr?.country || resolveCountryTaxRule(params.customer.country).countryCode;
  const [taxRateId, overagePriceId] = await Promise.all([
    ensureCountryTaxRateId(taxCountry),
    ensureOverageMeteredPriceId(),
  ]);

  for (const row of devices) {
    if (!row.summary.planTier) continue;
    if (row.device.stripeSubscriptionId) {
      await stripe.subscriptions.cancel(row.device.stripeSubscriptionId).catch(() => null);
    }
    const planPriceId = await ensureDevicePlanPriceId(row.summary.planTier);
    const sub = await stripe.subscriptions.create({
      customer: newStripeCust.id,
      default_payment_method: pm.id,
      items: [
        { price: planPriceId, quantity: 1, tax_rates: [taxRateId] },
        { price: overagePriceId, tax_rates: [taxRateId] },
      ],
      metadata: {
        customerId: params.customer.customerId,
        deviceId: row.device.deviceId,
        rigId: row.device.rigId,
        planTier: row.summary.planTier,
      },
    });
    await updateDeviceSubscriptionState(
      params.customer.customerId,
      row.device.deviceId,
      {
        stripeSubscriptionId: sub.id,
        planTier: row.summary.planTier,
        subscriptionStatus: "active",
      }
    );
  }

  await updateCustomerStripeState(params.customer.customerId, {
    stripeCustomerId: newStripeCust.id,
    stripeTestClockId: clock.id,
    testClockFrozenTime: clock.frozen_time,
    billingStatus: devices.some((d) => d.summary.planTier)
      ? "active"
      : params.customer.billingStatus,
  });

  return {
    stripeCustomerId: newStripeCust.id,
    stripeTestClockId: clock.id,
    testClockFrozenTime: clock.frozen_time,
  };
}

export async function advanceCustomerTestClock(params: {
  customer: Customer;
  actorEmail: string;
  days?: number;
}): Promise<{
  stripeCustomerId: string;
  stripeTestClockId: string;
  frozenTime: number;
  frozenTimeIso: string;
  clockStatus: string;
  renewedInvoicesCount: number;
}> {
  if (!isTestClockFeatureEnabled()) {
    throw new StripeServiceError(
      "STRIPE_NOT_CONFIGURED",
      "Test Clock controls are disabled in production.",
      403
    );
  }
  const stripe = getStripeClient();
  let { stripeCustomerId, stripeTestClockId } = await ensureStripeCustomerForTenant({
    customer: params.customer,
    email: params.actorEmail,
  });

  if (!stripeTestClockId) {
    const rebound = await rebindCustomerToTestClock({
      customer: params.customer,
      actorEmail: params.actorEmail,
    });
    stripeCustomerId = rebound.stripeCustomerId;
    stripeTestClockId = rebound.stripeTestClockId;
  }

  const currentClock = await stripe.testHelpers.testClocks.retrieve(stripeTestClockId);
  const advanceDays = params.days ?? 31;
  const targetFrozenTime = currentClock.frozen_time + advanceDays * 86_400;

  let clock = await stripe.testHelpers.testClocks.advance(stripeTestClockId, {
    frozen_time: targetFrozenTime,
  });

  // Poll briefly (up to ~12s) for Stripe Test Clock advancement to reach ready
  for (let i = 0; i < 6 && clock.status === "advancing"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    clock = await stripe.testHelpers.testClocks.retrieve(stripeTestClockId);
  }

  await updateCustomerStripeState(params.customer.customerId, {
    stripeCustomerId,
    stripeTestClockId: clock.id,
    testClockFrozenTime: clock.frozen_time,
  });

  // Synchronize newly generated renewal invoices and trigger idempotent 90d rollover
  const invList = await stripe.invoices.list({
    customer: stripeCustomerId,
    limit: 20,
  });
  let renewedInvoicesCount = 0;
  for (const inv of invList.data) {
    await syncStripeInvoiceRecord(inv, params.customer.customerId).catch(() => null);
    if (inv.status === "paid" && inv.billing_reason === "subscription_cycle") {
      await handleStripeInvoicePaid(inv).catch(() => null);
      renewedInvoicesCount += 1;
    }
  }

  return {
    stripeCustomerId,
    stripeTestClockId: clock.id,
    frozenTime: clock.frozen_time,
    frozenTimeIso: new Date(clock.frozen_time * 1000).toISOString(),
    clockStatus: clock.status,
    renewedInvoicesCount,
  };
}
