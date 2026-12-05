"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Clock,
  CreditCard,
  ExternalLink,
  FastForward,
  FileText,
  Globe,
  Minus,
  Plus,
  Receipt,
  ShoppingCart,
  X,
} from "lucide-react";
import { type InvoiceBreakupSummary } from "@/lib/billing/invoice-reconciler";
import {
  COUNTRY_TAX_CATALOG,
  CREDIT_PACK_CATALOG,
  DEVICE_PLAN_CATALOG,
  getCrossBorderTaxTreatment,
  resolveCountryTaxRule,
  type BillingAddress,
  type CreditLedgerEntry,
  type CreditPackTier,
  type Customer,
  type Device,
  type DeviceHoursSummary,
  type DevicePlanTier,
  type HourTopupRequest,
  type Rig,
} from "@/lib/domain/contracts";
import { type StripeInvoiceView } from "@/lib/stripe/server";

interface DeviceRow {
  device: Device;
  rig: Rig | null;
  summary: DeviceHoursSummary;
}

interface UpcomingPreviewPayload {
  stripePreviewAvailable: boolean;
  stripeLineItems: Array<{ description: string; amountCents: number }>;
  breakup: InvoiceBreakupSummary;
}

interface TestClockPayload {
  enabled: boolean;
  stripeTestClockId: string | null;
  frozenTime: number | null;
  frozenTimeIso: string | null;
  status: string | null;
}

interface ItemizedInvoiceDetailPayload {
  invoice: StripeInvoiceView;
  stripeLineItems: Array<{ description: string; amountCents: number }>;
  breakup: InvoiceBreakupSummary;
}

interface BillingConsoleProps {
  initialDevices: DeviceRow[];
  initialRequests: HourTopupRequest[];
  initialLedger: CreditLedgerEntry[];
  initialInvoices: StripeInvoiceView[];
  initialUpcomingPreview: UpcomingPreviewPayload | null;
  initialTestClock: TestClockPayload | null;
  initialCustomer: Customer;
  stripeState: {
    secretConfigured: boolean;
    publishableKeyConfigured: boolean;
    webhookSecretValid: boolean;
    webhookSecretHint: string | null;
    testClockControlsEnabled: boolean;
  };
  initialDeviceId?: string | null;
  initialFlow?: "plan" | "credits";
  initialCheckoutStatus?: string | null;
  initialSessionId?: string | null;
  initialPortalReturn?: boolean;
}

function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

function suggestCartForHours(hours: number): Record<CreditPackTier, number> {
  let rem = Math.max(1, hours);
  const qty15 = Math.floor(rem / 15);
  rem -= qty15 * 15;
  const qty10 = Math.floor(rem / 10);
  rem -= qty10 * 10;
  const qty3 = rem > 0 ? Math.ceil(rem / 3) : 0;
  return {
    credit_3h: qty3,
    credit_10h: qty10,
    credit_15h: qty15,
  };
}

export function BillingConsole({
  initialDevices,
  initialRequests,
  initialLedger,
  initialInvoices,
  initialUpcomingPreview,
  initialTestClock,
  initialCustomer,
  stripeState,
  initialDeviceId = null,
  initialFlow = "plan",
  initialCheckoutStatus = null,
  initialSessionId = null,
  initialPortalReturn = false,
}: BillingConsoleProps) {
  const [devices, setDevices] = useState<DeviceRow[]>(initialDevices);
  const [requests, setRequests] = useState<HourTopupRequest[]>(initialRequests);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>(initialLedger);
  const [invoices, setInvoices] = useState<StripeInvoiceView[]>(initialInvoices);
  const [upcomingPreview, setUpcomingPreview] =
    useState<UpcomingPreviewPayload | null>(initialUpcomingPreview);
  const [testClock, setTestClock] = useState<TestClockPayload | null>(
    initialTestClock
  );
  const [selectedInvoiceDetail, setSelectedInvoiceDetail] =
    useState<ItemizedInvoiceDetailPayload | null>(null);
  const [customer, setCustomer] = useState<Customer>(initialCustomer);
  const [busyId, setBusyId] = useState<string | null>(null);

  const defaultDevId =
    (initialDeviceId &&
    initialDevices.some((d) => d.device.deviceId === initialDeviceId)
      ? initialDeviceId
      : initialDevices.find((d) => !d.summary.planTier)?.device.deviceId ??
        initialDevices[0]?.device.deviceId) ?? "";

  const [selectedDevId, setSelectedDevId] = useState<string>(defaultDevId);
  const [activeFlow, setActiveFlow] = useState<"plan" | "credits">(initialFlow);
  const [selectedPlanTier, setSelectedPlanTier] =
    useState<DevicePlanTier>("pack_10h");
  const [cartQty, setCartQty] = useState<Record<CreditPackTier, number>>({
    credit_3h: 1,
    credit_10h: 0,
    credit_15h: 0,
  });
  const [activeTopupReqId, setActiveTopupReqId] = useState<string | null>(null);

  const savedAddr = customer.billingAddress ?? null;
  const defaultCountryCode =
    savedAddr?.country || resolveCountryTaxRule(customer.country).countryCode;

  const [editAddressOpen, setEditAddressOpen] = useState<boolean>(!savedAddr);
  const [addrName, setAddrName] = useState(
    savedAddr?.name || customer.companyName
  );
  const [addrLine1, setAddrLine1] = useState(savedAddr?.line1 || "");
  const [addrCity, setAddrCity] = useState(savedAddr?.city || "");
  const [addrState, setAddrState] = useState(savedAddr?.state || "");
  const [addrPostal, setAddrPostal] = useState(savedAddr?.postalCode || "");
  const [addrCountry, setAddrCountry] = useState(defaultCountryCode);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initialCheckoutStatus === "cancelled"
      ? "Stripe Checkout was cancelled. No charges were made."
      : initialPortalReturn
        ? "Returned from Stripe Billing Portal. Synced Tax ID and billing profile."
        : null
  );

  const refreshBilling = useCallback(async (syncPortalTax = false) => {
    const [sumRes, invRes, upcRes, clkRes, custRes] = await Promise.all([
      fetch("/api/billing/summary", { cache: "no-store" }),
      fetch("/api/billing/invoices", { cache: "no-store" }),
      fetch("/api/billing/invoices/upcoming", { cache: "no-store" }),
      stripeState.testClockControlsEnabled
        ? fetch("/api/billing/test-clock/advance", { cache: "no-store" })
        : Promise.resolve(null),
      syncPortalTax
        ? fetch("/api/billing/customer?refresh=1", { cache: "no-store" })
        : Promise.resolve(null),
    ]);
    const sumJson = await sumRes.json();
    if (sumRes.ok && sumJson.ok && sumJson.data) {
      setDevices(sumJson.data.devices as DeviceRow[]);
      setRequests(sumJson.data.topupRequests as HourTopupRequest[]);
      setLedger(sumJson.data.ledger as CreditLedgerEntry[]);
      if (sumJson.data.customer) {
        const nextCust = sumJson.data.customer as Customer;
        setCustomer(nextCust);
        if (nextCust.billingAddress) {
          setAddrName(nextCust.billingAddress.name);
          setAddrLine1(nextCust.billingAddress.line1);
          setAddrCity(nextCust.billingAddress.city);
          setAddrState(nextCust.billingAddress.state || "");
          setAddrPostal(nextCust.billingAddress.postalCode);
          setAddrCountry(nextCust.billingAddress.country);
          setEditAddressOpen(false);
        }
      }
    }
    const invJson = await invRes.json();
    if (invRes.ok && invJson.ok && Array.isArray(invJson.data?.invoices)) {
      setInvoices(invJson.data.invoices as StripeInvoiceView[]);
    }
    const upcJson = await upcRes.json();
    if (upcRes.ok && upcJson.ok && upcJson.data) {
      setUpcomingPreview(upcJson.data as UpcomingPreviewPayload);
    }
    if (clkRes) {
      const clkJson = await clkRes.json();
      if (clkRes.ok && clkJson.ok && clkJson.data) {
        setTestClock(clkJson.data as TestClockPayload);
      }
    }
    if (custRes) {
      const custJson = await custRes.json();
      if (custRes.ok && custJson.ok && custJson.data) {
        setCustomer((prev) => ({
          ...prev,
          taxIdType: custJson.data.taxIdType ?? prev.taxIdType,
          taxIdValue: custJson.data.taxIdValue ?? prev.taxIdValue,
        }));
      }
    }
  }, [stripeState.testClockControlsEnabled]);

  useEffect(() => {
    if (initialPortalReturn) {
      void refreshBilling(true);
    }
  }, [initialPortalReturn, refreshBilling]);

  // Verify completed Stripe Checkout on return from Stripe hosted page
  useEffect(() => {
    if (initialCheckoutStatus !== "success" || !initialSessionId) return;
    let cancelled = false;
    setBusyId("verify_checkout");
    fetch(
      `/api/billing/checkout/verify?session_id=${encodeURIComponent(initialSessionId)}`,
      { cache: "no-store" }
    )
      .then((r) => r.json())
      .then(async (json) => {
        if (cancelled) return;
        if (!json.ok) {
          setError(
            json?.error?.message ?? "Could not verify Stripe Checkout session."
          );
          return;
        }
        const hrs = ((json.data?.grantedMinutes ?? 0) / 60).toFixed(2);
        setNotice(
          json.data?.kind === "device_plan"
            ? `Stripe subscription activated! +${hrs} plan hrs added to ${json.data.deviceId}.`
            : `Stripe credit purchase complete! +${hrs} extra credit hrs added to ${json.data.deviceId}.`
        );
        await refreshBilling(true);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Failed to verify Stripe Checkout completion.");
        }
      })
      .finally(() => {
        if (!cancelled) setBusyId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCheckoutStatus, initialSessionId, refreshBilling]);

  const taxRule = resolveCountryTaxRule(addrCountry);
  const crossBorderInfo = getCrossBorderTaxTreatment(
    customer.billingAddress?.country || addrCountry
  );

  function buildBillingAddressIfComplete(): BillingAddress | undefined {
    if (
      !addrName.trim() ||
      !addrLine1.trim() ||
      !addrCity.trim() ||
      !addrPostal.trim() ||
      !addrCountry.trim()
    ) {
      return undefined;
    }
    return {
      name: addrName.trim(),
      line1: addrLine1.trim(),
      city: addrCity.trim(),
      state: addrState.trim(),
      postalCode: addrPostal.trim(),
      country: addrCountry.trim().toUpperCase(),
    };
  }

  async function handleStartPlanCheckout() {
    if (!selectedDevId) {
      setError("Pair a device first before subscribing to a plan.");
      return;
    }
    const addr = buildBillingAddressIfComplete();
    if (!customer.billingAddress && !addr) {
      setEditAddressOpen(true);
      setError(
        "Enter your company billing address and country to apply statutory tax rates before Checkout."
      );
      return;
    }

    setError(null);
    setNotice(null);
    setBusyId("checkout_plan");
    try {
      const res = await fetch("/api/billing/checkout/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDevId,
          planTier: selectedPlanTier,
          ...(addr ? { billingAddress: addr } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.checkoutUrl) {
        throw new Error(
          json?.error?.message ?? "Failed to create Stripe Checkout session."
        );
      }
      window.location.href = json.data.checkoutUrl;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start plan checkout."
      );
      setBusyId(null);
    }
  }

  async function handleStartCreditsCheckout() {
    if (!selectedDevId) {
      setError("Select a paired device for the extra credits.");
      return;
    }
    const items = (Object.entries(cartQty) as Array<[CreditPackTier, number]>)
      .filter(([, qty]) => qty > 0)
      .map(([tier, quantity]) => ({ tier, quantity }));

    if (items.length === 0) {
      setError("Add at least one credit pack (3h, 10h, or 15h) to the cart.");
      return;
    }

    const addr = editAddressOpen ? buildBillingAddressIfComplete() : undefined;
    setError(null);
    setNotice(null);
    setBusyId("checkout_credits");
    try {
      const res = await fetch("/api/billing/checkout/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDevId,
          items,
          ...(activeTopupReqId ? { topupRequestId: activeTopupReqId } : {}),
          ...(addr ? { billingAddress: addr } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.checkoutUrl) {
        throw new Error(
          json?.error?.message ?? "Failed to create Stripe Credits Checkout."
        );
      }
      window.location.href = json.data.checkoutUrl;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start credit checkout."
      );
      setBusyId(null);
    }
  }

  async function handleOpenPortal() {
    setError(null);
    setBusyId("portal");
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.portalUrl) {
        throw new Error(json?.error?.message ?? "Failed to open Billing Portal.");
      }
      window.location.href = json.data.portalUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open portal.");
      setBusyId(null);
    }
  }

  async function handleViewInvoiceBreakdown(invoiceId: string) {
    setError(null);
    setBusyId(`inv_${invoiceId}`);
    try {
      const res = await fetch(`/api/billing/invoices/${invoiceId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json?.error?.message ?? "Failed to load invoice breakdown.");
      }
      setSelectedInvoiceDetail(json.data as ItemizedInvoiceDetailPayload);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load invoice detail."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdvanceTestClock() {
    setError(null);
    setNotice(null);
    setBusyId("advance_clock");
    try {
      const res = await fetch("/api/billing/test-clock/advance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: 31 }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(
          json?.error?.message ?? "Failed to advance Stripe Test Clock."
        );
      }
      setNotice(
        `Stripe Test Clock advanced +31 days (${new Date(json.data.frozenTimeIso).toLocaleDateString()}). Clock status: ${json.data.clockStatus}. Renewed invoices synced: ${json.data.renewedInvoicesCount}.`
      );
      await refreshBilling();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Test clock advancement failed."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleReviewRequest(
    reqItem: HourTopupRequest,
    action: "approve" | "reject"
  ) {
    setError(null);
    setNotice(null);
    setBusyId(reqItem.requestId);
    try {
      const res = await fetch(`/api/billing/topup-requests/${reqItem.requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to update request.");
      }
      if (action === "approve") {
        setSelectedDevId(reqItem.deviceId);
        setActiveTopupReqId(reqItem.requestId);
        setCartQty(suggestCartForHours(reqItem.requestedHours));
        setActiveFlow("credits");
        setNotice(
          `Approved +${reqItem.requestedHours}h request for ${reqItem.rigName} · ${reqItem.cameraAngle}. Adjust your mix-and-match packs below and pay with Stripe.`
        );
      } else {
        setNotice("Top-up request rejected.");
      }
      await refreshBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setBusyId(null);
    }
  }

  const totalPlanMins = devices.reduce(
    (s, d) => s + d.summary.planMinutesRemaining,
    0
  );
  const totalExtraMins = devices.reduce(
    (s, d) => s + d.summary.extraCreditMinutesRemaining,
    0
  );
  const totalOverageMins = devices.reduce(
    (s, d) => s + d.summary.pendingOverageMinutes,
    0
  );

  const selectedPlan = DEVICE_PLAN_CATALOG[selectedPlanTier];
  const planTaxCents = Math.round(
    (selectedPlan.monthlyPriceCents * taxRule.percentage) / 100
  );
  const planTotalCents = selectedPlan.monthlyPriceCents + planTaxCents;

  const cartHours = (
    Object.entries(cartQty) as Array<[CreditPackTier, number]>
  ).reduce(
    (sum, [tier, qty]) => sum + CREDIT_PACK_CATALOG[tier].hours * qty,
    0
  );
  const cartSubtotalCents = (
    Object.entries(cartQty) as Array<[CreditPackTier, number]>
  ).reduce(
    (sum, [tier, qty]) => sum + CREDIT_PACK_CATALOG[tier].priceCents * qty,
    0
  );
  const cartTaxCents = Math.round(
    (cartSubtotalCents * taxRule.percentage) / 100
  );
  const cartTotalCents = cartSubtotalCents + cartTaxCents;

  const selectedDeviceRow = devices.find(
    (d) => d.device.deviceId === selectedDevId
  );

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="surface-panel p-3 border-[var(--accent-red)] text-xs font-mono-tech text-[var(--accent-red)]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="surface-panel p-3 border-[var(--border-strong)] text-xs font-mono-tech">
          {notice}
        </div>
      )}

      {stripeState.webhookSecretHint && (
        <div className="surface-panel p-3 border-[var(--border-hairline)] text-[11px] font-mono-tech text-[var(--ink-secondary)]">
          WEBHOOK NOTE: {stripeState.webhookSecretHint}
        </div>
      )}

      {/* Cross-Border B2B Export Profile & Stripe Customer Portal */}
      <div className="surface-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <Globe className="h-4 w-4 text-[var(--ink-secondary)] mt-0.5 shrink-0" strokeWidth={1.5} />
          <div className="space-y-0.5 text-xs">
            <div className="font-mono-tech uppercase text-[11px]">
              Cross-Border B2B Profile · {crossBorderInfo.customerCountryName} (USD)
            </div>
            <div className="text-[var(--ink-secondary)]">
              {crossBorderInfo.treatmentNote}
              {customer.taxIdValue
                ? ` · Tax ID: ${customer.taxIdValue} (${customer.taxIdType ?? "verified"})`
                : " · Business Tax ID (GSTIN/VAT/TRN) collected during Checkout or Portal"}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={busyId !== null || !stripeState.secretConfigured}
          onClick={handleOpenPortal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--border-strong)] font-mono-tech text-[11px] uppercase hover:bg-[var(--bg-surface-alt)] disabled:opacity-40 cursor-pointer shrink-0"
        >
          <span>{busyId === "portal" ? "Opening Portal..." : "Customer Portal & Tax ID"}</span>
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      </div>

      {/* Billing Admin Wallet Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-panel p-4 space-y-1">
          <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
            Plan Hours (90d Rollover)
          </div>
          <div className="font-mono-tech text-2xl tabular-nums">
            {(totalPlanMins / 60).toFixed(2)} hrs
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
            {totalPlanMins} min · Consumed first
          </div>
        </div>

        <div className="surface-panel p-4 space-y-1">
          <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
            Extra Credit Hours
          </div>
          <div className="font-mono-tech text-2xl tabular-nums">
            {(totalExtraMins / 60).toFixed(2)} hrs
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
            {totalExtraMins} min · Used after plan hours
          </div>
        </div>

        <div className="surface-panel p-4 space-y-1">
          <div className="text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]">
            Accrued Overage (Option A)
          </div>
          <div className="font-mono-tech text-2xl tabular-nums">
            {(totalOverageMins / 60).toFixed(2)} hrs
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)]">
            {totalOverageMins} min · Next Stripe invoice
          </div>
        </div>
      </div>

      {/* Step 1 & Step 2 Checkout Flow: Monthly Plan Selection OR Mix-and-Match Credits Cart */}
      <div className="surface-panel p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 hairline-b pb-3">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              {activeFlow === "plan"
                ? "STEP 1 // PER-DEVICE MONTHLY PLAN & TAXES"
                : "STEP 2 // MIX-AND-MATCH EXTRA CREDITS CART"}
            </div>
            <h2 className="text-base font-medium mt-0.5">
              {activeFlow === "plan"
                ? "Select Monthly Subscription Plan (10h / 25h / 50h)"
                : "Extra Credit Packs Cart (3h · 10h · 15h)"}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFlow("plan")}
              className={`px-3 py-1.5 rounded-full text-[11px] font-mono-tech uppercase cursor-pointer border ${
                activeFlow === "plan"
                  ? "bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-[var(--ink-primary)]"
                  : "border-[var(--border-hairline)] text-[var(--ink-secondary)]"
              }`}
            >
              Monthly Plan
            </button>
            <button
              type="button"
              onClick={() => setActiveFlow("credits")}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-mono-tech uppercase cursor-pointer border ${
                activeFlow === "credits"
                  ? "bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-[var(--ink-primary)]"
                  : "border-[var(--border-hairline)] text-[var(--ink-secondary)]"
              }`}
            >
              <ShoppingCart className="h-3 w-3" strokeWidth={1.5} />
              <span>Credits Cart</span>
            </button>
          </div>
        </div>

        {/* Target Device Picker */}
        <div className="space-y-1.5">
          <label
            htmlFor="checkout-device"
            className="block text-[10px] font-mono-tech uppercase text-[var(--ink-secondary)]"
          >
            Target Paired Device / Smart Glasses
          </label>
          <select
            id="checkout-device"
            value={selectedDevId}
            onChange={(e) => {
              setSelectedDevId(e.target.value);
              setActiveTopupReqId(null);
            }}
            className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
          >
            {devices.length === 0 ? (
              <option value="">No paired devices yet</option>
            ) : (
              devices.map(({ device, rig, summary }) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {rig?.rigName ?? device.rigId} · {device.cameraAngle} (
                  {device.deviceLabel}) —{" "}
                  {summary.planTier
                    ? DEVICE_PLAN_CATALOG[summary.planTier].name
                    : "NO MONTHLY PLAN YET"}
                </option>
              ))
            )}
          </select>
          {devices.length === 0 && (
            <div className="text-[11px] font-mono-tech text-[var(--accent-red)]">
              No paired device found yet for this organization. Pair a device in{" "}
              <Link href="/rigs" className="underline">
                Rigs
              </Link>{" "}
              or{" "}
              <Link href="/rig" className="underline">
                Rig HUD
              </Link>{" "}
              first before checking out a plan.
            </div>
          )}
          {selectedDeviceRow && !selectedDeviceRow.summary.planTier && (
            <div className="text-[11px] font-mono-tech text-[var(--accent-red)]">
              This device has no monthly plan assigned yet. Choose 10h, 25h, or
              50h/mo below and proceed to Stripe Checkout.
            </div>
          )}
        </div>

        {activeFlow === "plan" ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Object.values(DEVICE_PLAN_CATALOG).map((plan) => {
              const active = selectedPlanTier === plan.tier;
              return (
                <button
                  key={plan.tier}
                  type="button"
                  onClick={() => setSelectedPlanTier(plan.tier)}
                  className={`text-left p-4 rounded-[3px] border transition-colors cursor-pointer space-y-2 ${
                    active
                      ? "border-[var(--ink-primary)] bg-[var(--bg-surface-alt)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-xs uppercase font-medium">
                      {plan.name}
                    </span>
                    {active && (
                      <span className="font-mono-tech text-[10px] uppercase px-1.5 py-0.5 bg-[var(--ink-primary)] text-[var(--bg-canvas)] rounded-[2px]">
                        SELECTED
                      </span>
                    )}
                  </div>
                  <div className="font-mono-tech text-xl tabular-nums">
                    {formatCents(plan.monthlyPriceCents, plan.currency)}
                    <span className="text-xs text-[var(--ink-secondary)]">
                      /mo
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--ink-secondary)]">
                    Includes {plan.includedHours}h/mo · Unused hours roll over 90
                    days · Overage $1.25/min (2× emergency)
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {activeTopupReqId && (
              <div className="p-2.5 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] flex items-center justify-between text-xs font-mono-tech">
                <span>Fulfilling Supervisor Request: {activeTopupReqId}</span>
                <button
                  type="button"
                  onClick={() => setActiveTopupReqId(null)}
                  className="underline cursor-pointer"
                >
                  Clear Link
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {Object.values(CREDIT_PACK_CATALOG).map((pack) => {
                const qty = cartQty[pack.tier] ?? 0;
                return (
                  <div
                    key={pack.tier}
                    className={`p-4 rounded-[3px] border space-y-3 ${
                      qty > 0
                        ? "border-[var(--ink-primary)] bg-[var(--bg-surface-alt)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-mono-tech text-xs uppercase font-medium">
                        {pack.name}
                      </div>
                      <div className="font-mono-tech text-lg tabular-nums">
                        {formatCents(pack.priceCents, pack.currency)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono-tech text-[var(--ink-secondary)]">
                        +{pack.hours * qty} hrs total
                      </span>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Decrease ${pack.name}`}
                          onClick={() =>
                            setCartQty((prev) => ({
                              ...prev,
                              [pack.tier]: Math.max(0, (prev[pack.tier] ?? 0) - 1),
                            }))
                          }
                          className="h-7 w-7 inline-flex items-center justify-center rounded-[2px] border border-[var(--border-hairline)] cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                        <span className="font-mono-tech text-sm tabular-nums w-6 text-center">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${pack.name}`}
                          onClick={() =>
                            setCartQty((prev) => ({
                              ...prev,
                              [pack.tier]: (prev[pack.tier] ?? 0) + 1,
                            }))
                          }
                          className="h-7 w-7 inline-flex items-center justify-center rounded-[2px] border border-[var(--border-strong)] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Billing Address & Country Tax Selector */}
        <div className="surface-panel-alt p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono-tech text-[11px] uppercase">
                Billing Address &amp; Country Tax ({taxRule.taxLabel} ·{" "}
                {taxRule.percentage}%) · Business Tax ID Enabled
              </div>
              {customer.billingAddress && !editAddressOpen && (
                <div className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  Auto-filled from Stripe Customer: {customer.billingAddress.name} ·{" "}
                  {customer.billingAddress.line1}, {customer.billingAddress.city}{" "}
                  {customer.billingAddress.postalCode},{" "}
                  {customer.billingAddress.country}
                </div>
              )}
            </div>
            {customer.billingAddress && (
              <button
                type="button"
                onClick={() => setEditAddressOpen((v) => !v)}
                className="text-xs font-mono-tech uppercase underline cursor-pointer"
              >
                {editAddressOpen ? "Use Saved Address" : "Edit Address"}
              </button>
            )}
          </div>

          {editAddressOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-1">
              <input
                type="text"
                value={addrName}
                onChange={(e) => setAddrName(e.target.value)}
                placeholder="Billing Contact / Entity"
                className="lg:col-span-2 h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
              <input
                type="text"
                value={addrLine1}
                onChange={(e) => setAddrLine1(e.target.value)}
                placeholder="Street Address Line 1"
                className="lg:col-span-2 h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
              <input
                type="text"
                value={addrCity}
                onChange={(e) => setAddrCity(e.target.value)}
                placeholder="City"
                className="h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
              <input
                type="text"
                value={addrPostal}
                onChange={(e) => setAddrPostal(e.target.value)}
                placeholder="Postal / ZIP"
                className="h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
              <input
                type="text"
                value={addrState}
                onChange={(e) => setAddrState(e.target.value)}
                placeholder="State / Region (optional)"
                className="sm:col-span-1 lg:col-span-2 h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
              />
              <select
                aria-label="Billing Country"
                value={addrCountry}
                onChange={(e) => setAddrCountry(e.target.value)}
                className="sm:col-span-1 lg:col-span-4 h-9 px-2.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
              >
                {COUNTRY_TAX_CATALOG.map((c) => (
                  <option key={c.countryCode} value={c.countryCode}>
                    {c.countryName} ({c.countryCode}) — {c.taxLabel} {c.percentage}%
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Order Total & Stripe Checkout CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 hairline-t pt-4">
          {activeFlow === "plan" ? (
            <div className="space-y-0.5 text-xs font-mono-tech tabular-nums">
              <div>
                {selectedPlan.name}:{" "}
                {formatCents(selectedPlan.monthlyPriceCents, selectedPlan.currency)}
                /mo + {taxRule.taxLabel} ({taxRule.percentage}%):{" "}
                {formatCents(planTaxCents, selectedPlan.currency)}
              </div>
              <div className="text-sm font-medium text-[var(--ink-primary)]">
                Total Due Today:{" "}
                {formatCents(planTotalCents, selectedPlan.currency)}/mo
              </div>
            </div>
          ) : (
            <div className="space-y-0.5 text-xs font-mono-tech tabular-nums">
              <div>
                Cart Hours: +{cartHours} hrs · Subtotal:{" "}
                {formatCents(cartSubtotalCents, "USD")} + {taxRule.taxLabel} (
                {taxRule.percentage}%): {formatCents(cartTaxCents, "USD")}
              </div>
              <div className="text-sm font-medium text-[var(--ink-primary)]">
                Total Due Today: {formatCents(cartTotalCents, "USD")}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={
              busyId !== null ||
              !selectedDevId ||
              !stripeState.secretConfigured ||
              (activeFlow === "credits" && cartHours === 0)
            }
            onClick={
              activeFlow === "plan"
                ? handleStartPlanCheckout
                : handleStartCreditsCheckout
            }
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] px-6 h-11 font-mono-tech text-xs uppercase tracking-wider font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <CreditCard className="h-4 w-4" strokeWidth={1.5} />
            <span>
              {busyId === "checkout_plan" || busyId === "checkout_credits"
                ? "Opening Stripe Checkout..."
                : activeFlow === "plan"
                  ? "Proceed to Monthly Plan Checkout"
                  : "Pay Mix & Match Credits with Stripe"}
            </span>
          </button>
        </div>
      </div>

      {/* Upcoming Invoice Preview (Pre-Finalization) */}
      {upcomingPreview && (
        <div className="surface-panel p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 hairline-b pb-3">
            <div>
              <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                UPCOMING INVOICE PREVIEW // PRE-FINALIZATION
              </div>
              <h2 className="text-base font-medium mt-0.5">
                Projected Next Cycle Charge (
                {new Date(upcomingPreview.breakup.periodStartIso).toLocaleDateString()} –{" "}
                {new Date(upcomingPreview.breakup.periodEndIso).toLocaleDateString()})
              </h2>
            </div>
            <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
              {upcomingPreview.stripePreviewAvailable
                ? "LIVE STRIPE PREVIEW"
                : "PROJECTED LOCAL PREVIEW"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-tech tabular-nums">
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] text-[var(--ink-secondary)] uppercase">
                Base Subscriptions
              </div>
              <div className="text-base mt-1">
                {formatCents(
                  upcomingPreview.breakup.baseSubscriptionSubtotalCents,
                  upcomingPreview.breakup.currency
                )}
              </div>
            </div>
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] text-[var(--ink-secondary)] uppercase">
                Credit Offsets Used
              </div>
              <div className="text-base mt-1">
                {upcomingPreview.breakup.includedPlanMinutesApplied +
                  upcomingPreview.breakup.prepaidCreditMinutesApplied}{" "}
                min (0 double charge)
              </div>
            </div>
            <div className="surface-panel-alt p-3">
              <div className="text-[10px] text-[var(--ink-secondary)] uppercase">
                {upcomingPreview.breakup.crossBorderTax.taxLabel} (
                {upcomingPreview.breakup.crossBorderTax.percentage}%)
              </div>
              <div className="text-base mt-1">
                {formatCents(
                  upcomingPreview.breakup.taxCents,
                  upcomingPreview.breakup.currency
                )}
              </div>
            </div>
            <div className="surface-panel-alt p-3 border border-[var(--border-strong)]">
              <div className="text-[10px] text-[var(--ink-secondary)] uppercase">
                Est. Total Payable
              </div>
              <div className="text-base font-medium mt-1">
                {formatCents(
                  upcomingPreview.breakup.totalPayableCents,
                  upcomingPreview.breakup.currency
                )}
              </div>
            </div>
          </div>

          <div className="text-[11px] font-mono-tech text-[var(--ink-secondary)]">
            Period Usage: {upcomingPreview.breakup.standardMinutesTotal}m standard +{" "}
            {upcomingPreview.breakup.emergencyMinutesTotal}m emergency (@2x) · Overage:{" "}
            {upcomingPreview.breakup.overageMinutesTotal}m (
            {formatCents(
              upcomingPreview.breakup.overageChargesCents,
              upcomingPreview.breakup.currency
            )}
            )
          </div>
        </div>
      )}

      {/* Pending Rig Supervisor Top-Up Requests */}
      <div className="surface-panel p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between hairline-b pb-3">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              SUPERVISOR HOUR REQUESTS
            </div>
            <h2 className="text-base font-medium mt-0.5">
              Pending Top-Up Approvals (
              {requests.filter((r) => r.status === "pending").length})
            </h2>
          </div>
          <Clock className="h-4 w-4 text-[var(--ink-secondary)]" strokeWidth={1.5} />
        </div>

        {requests.length === 0 ? (
          <div className="text-xs font-mono-tech text-[var(--ink-secondary)] py-3 text-center">
            NO HOUR TOP-UP REQUESTS FROM RIG SUPERVISORS YET
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {requests.map((req) => (
              <div
                key={req.requestId}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tech font-medium">
                      +{req.requestedHours} hrs requested
                    </span>
                    <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)]">
                      {req.status}
                    </span>
                  </div>
                  <div className="text-[var(--ink-secondary)]">
                    {req.rigName} · {req.cameraAngle} ({req.deviceLabel}) · By{" "}
                    {req.requestedByName}
                    {req.note ? ` — "${req.note}"` : ""}
                  </div>
                </div>

                {req.status === "pending" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === req.requestId}
                      onClick={() => handleReviewRequest(req, "approve")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-[11px] uppercase cursor-pointer"
                    >
                      <Check className="h-3 w-3" strokeWidth={1.5} />
                      <span>Approve &amp; Buy Credits</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.requestId}
                      onClick={() => handleReviewRequest(req, "reject")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-hairline)] font-mono-tech text-[11px] uppercase text-[var(--ink-secondary)] hover:border-[var(--accent-red)] hover:text-[var(--accent-red)] cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.5} />
                      <span>Reject</span>
                    </button>
                  </div>
                )}

                {req.status === "approved" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDevId(req.deviceId);
                      setActiveTopupReqId(req.requestId);
                      setCartQty(suggestCartForHours(req.requestedHours));
                      setActiveFlow("credits");
                    }}
                    className="px-3 py-1 rounded-full border border-[var(--border-strong)] font-mono-tech text-[11px] uppercase cursor-pointer shrink-0"
                  >
                    Open Credit Cart
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Device Hour Wallets */}
      <div className="surface-panel p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between hairline-b pb-3">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              PER-DEVICE WALLETS
            </div>
            <h2 className="text-base font-medium mt-0.5">
              Plan Hours vs. Extra Credit Hours by Device
            </h2>
          </div>
          <CreditCard className="h-4 w-4 text-[var(--ink-secondary)]" strokeWidth={1.5} />
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          {devices.map(({ device, rig, summary }) => (
            <div
              key={device.deviceId}
              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-1">
                <div className="font-mono-tech font-medium">
                  {rig?.rigName ?? device.rigId} · {device.cameraAngle}
                </div>
                <div className="text-[var(--ink-secondary)]">
                  {device.deviceLabel} · Plan:{" "}
                  {summary.planTier
                    ? `${DEVICE_PLAN_CATALOG[summary.planTier].name} (${summary.subscriptionStatus})`
                    : "No Monthly Plan Yet"}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono-tech tabular-nums">
                <div className="px-2 py-1 surface-panel-alt">
                  PLAN: {(summary.planMinutesRemaining / 60).toFixed(2)}h
                </div>
                <div className="px-2 py-1 surface-panel-alt">
                  EXTRA: {(summary.extraCreditMinutesRemaining / 60).toFixed(2)}h
                </div>
                <div className="px-2 py-1 border border-[var(--border-strong)] rounded-[2px]">
                  TOTAL: {(summary.totalMinutesRemaining / 60).toFixed(2)}h
                </div>
                {!summary.planTier ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDevId(device.deviceId);
                      setActiveFlow("plan");
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-[10px] uppercase cursor-pointer"
                  >
                    Select Plan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDevId(device.deviceId);
                      setActiveFlow("credits");
                    }}
                    className="px-2.5 py-1 rounded-full border border-[var(--border-strong)] text-[10px] uppercase cursor-pointer"
                  >
                    + Buy Credits
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Stripe Invoices & Itemized Session-Level Breakdown */}
      <div className="surface-panel p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between hairline-b pb-3">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              STRIPE INVOICING &amp; SESSION BREAKUP
            </div>
            <h2 className="text-base font-medium mt-0.5">
              Invoices ({invoices.length})
            </h2>
          </div>
          <FileText className="h-4 w-4 text-[var(--ink-secondary)]" strokeWidth={1.5} />
        </div>

        {invoices.length === 0 ? (
          <div className="text-xs font-mono-tech text-[var(--ink-secondary)] py-3 text-center">
            NO STRIPE INVOICES YET — COMPLETE A PLAN OR CREDIT CHECKOUT ABOVE
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)] text-xs font-mono-tech">
            {invoices.map((inv) => (
              <div
                key={inv.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="font-medium">
                    {inv.number ?? inv.id} ·{" "}
                    <span className="uppercase">{inv.status ?? "draft"}</span>
                  </div>
                  <div className="text-[var(--ink-secondary)]">
                    {inv.description || "RemoteRig Billing"} ·{" "}
                    {new Date(inv.createdAt).toLocaleDateString()}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="text-[var(--ink-secondary)]">
                    Sub {formatCents(inv.subtotalCents, inv.currency)} + Tax{" "}
                    {formatCents(inv.taxCents, inv.currency)}
                  </span>
                  <span className="font-medium">
                    {formatCents(inv.totalCents, inv.currency)}
                  </span>
                  <button
                    type="button"
                    disabled={busyId === `inv_${inv.id}`}
                    onClick={() => handleViewInvoiceBreakdown(inv.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--border-strong)] text-[10px] uppercase cursor-pointer"
                  >
                    <Receipt className="h-3 w-3" strokeWidth={1.5} />
                    <span>Breakdown</span>
                  </button>
                  {inv.hostedInvoiceUrl && (
                    <a
                      href={inv.hostedInvoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline"
                    >
                      <span>Stripe</span>
                      <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Itemized Invoice Breakdown Drawer / Panel */}
        {selectedInvoiceDetail && (
          <div className="surface-panel-alt p-4 space-y-4 border border-[var(--border-strong)]">
            <div className="flex items-center justify-between hairline-b pb-2">
              <div>
                <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                  ITEMIZED INVOICE BREAKUP ·{" "}
                  {selectedInvoiceDetail.invoice.number ??
                    selectedInvoiceDetail.invoice.id}
                </div>
                <div className="text-xs font-mono-tech mt-0.5">
                  Period:{" "}
                  {new Date(
                    selectedInvoiceDetail.breakup.periodStartIso
                  ).toLocaleDateString()}{" "}
                  –{" "}
                  {new Date(
                    selectedInvoiceDetail.breakup.periodEndIso
                  ).toLocaleDateString()}{" "}
                  · {selectedInvoiceDetail.breakup.crossBorderTax.treatmentNote}
                  {selectedInvoiceDetail.breakup.crossBorderTax.taxIdValue
                    ? ` · Tax ID: ${selectedInvoiceDetail.breakup.crossBorderTax.taxIdValue}`
                    : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoiceDetail(null)}
                className="text-xs font-mono-tech uppercase underline cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono-tech tabular-nums">
              <div>
                Base / Line Subtotal:{" "}
                {formatCents(
                  selectedInvoiceDetail.breakup.subtotalBeforeTaxCents,
                  selectedInvoiceDetail.breakup.currency
                )}
              </div>
              <div>
                Standard Mins:{" "}
                {selectedInvoiceDetail.breakup.standardMinutesTotal}m (
                {formatCents(
                  selectedInvoiceDetail.breakup.standardGrossValueCents,
                  selectedInvoiceDetail.breakup.currency
                )}
                )
              </div>
              <div>
                Emergency Mins:{" "}
                {selectedInvoiceDetail.breakup.emergencyMinutesTotal}m (@2x)
              </div>
              <div>
                Plan / Credit Offsets:{" "}
                {selectedInvoiceDetail.breakup.includedPlanMinutesApplied}m +{" "}
                {selectedInvoiceDetail.breakup.prepaidCreditMinutesApplied}m
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono-tech">
                <thead>
                  <tr className="hairline-b text-[10px] uppercase text-[var(--ink-secondary)]">
                    <th className="py-1.5 pr-3 font-normal">Session</th>
                    <th className="py-1.5 pr-3 font-normal">Rig · Angle</th>
                    <th className="py-1.5 pr-3 font-normal">Window</th>
                    <th className="py-1.5 pr-3 font-normal">Std / Emg</th>
                    <th className="py-1.5 pr-3 font-normal">Offsets</th>
                    <th className="py-1.5 text-right font-normal">Overage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {selectedInvoiceDetail.breakup.sessionLines.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-3 text-center text-[var(--ink-secondary)]"
                      >
                        No expert sessions closed inside this invoice window.
                      </td>
                    </tr>
                  ) : (
                    selectedInvoiceDetail.breakup.sessionLines.map((row) => (
                      <tr key={row.sessionId}>
                        <td className="py-2 pr-3">{row.sessionId}</td>
                        <td className="py-2 pr-3">
                          {row.rigName} · {row.cameraAngle}
                        </td>
                        <td className="py-2 pr-3 uppercase">{row.rateWindow}</td>
                        <td className="py-2 pr-3 tabular-nums">
                          {row.standardMinutes}m / {row.emergencyMinutes}m
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          -{row.planOffsetMinutes + row.creditOffsetMinutes}m
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {row.overageMinutes}m (
                          {formatCents(
                            row.netChargeCents,
                            selectedInvoiceDetail.breakup.currency
                          )}
                          )
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Demo Controls: Stripe Test Clock (+31 Days Auto-Renewal Simulator) */}
      {stripeState.testClockControlsEnabled && (
        <div className="surface-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[var(--border-strong)]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 font-mono-tech text-xs uppercase">
              <FastForward className="h-4 w-4" strokeWidth={1.5} />
              <span>Demo Controls: Simulate Monthly Auto-Renewal (+31 Days)</span>
            </div>
            <div className="text-xs font-mono-tech text-[var(--ink-secondary)]">
              {testClock?.stripeTestClockId
                ? `Test Clock ${testClock.stripeTestClockId} · Simulated UTC: ${testClock.frozenTimeIso ? new Date(testClock.frozenTimeIso).toUTCString() : "ready"} (${testClock.status ?? "ready"})`
                : "Click Advance Test Clock (+31 Days) to bind a Stripe Test Clock Customer and simulate next cycle renewal."}
            </div>
          </div>

          <button
            type="button"
            disabled={busyId !== null || !stripeState.secretConfigured}
            onClick={handleAdvanceTestClock}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-full border border-[var(--border-strong)] bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase cursor-pointer disabled:opacity-40 shrink-0"
          >
            <FastForward className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>
              {busyId === "advance_clock"
                ? "Advancing +31 Days..."
                : "Advance Test Clock (+31 Days)"}
            </span>
          </button>
        </div>
      )}

      {/* Append-Only Credit Ledger */}
      <div className="surface-panel p-4 sm:p-5 space-y-3">
        <div className="font-mono-tech text-xs uppercase text-[var(--ink-secondary)] hairline-b pb-2">
          Append-Only Credit &amp; Overage Ledger ({ledger.length})
        </div>
        {ledger.length === 0 ? (
          <div className="text-xs font-mono-tech text-[var(--ink-secondary)] py-3 text-center">
            NO LEDGER ENTRIES RECORDED YET
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)] text-xs font-mono-tech">
            {ledger.slice(0, 20).map((entry) => (
              <div
                key={entry.entryId}
                className="py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="uppercase font-medium">
                    {entry.transactionType}
                  </span>{" "}
                  <span className="text-[var(--ink-secondary)]">
                    [{entry.bucketSource}] · {entry.note}
                  </span>
                </div>
                <div className="tabular-nums shrink-0">
                  {entry.minutes > 0 ? `+${entry.minutes}m` : `${entry.minutes}m`}
                  {entry.amountCents > 0
                    ? ` · ${formatCents(entry.amountCents, entry.currency)}`
                    : ""}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
