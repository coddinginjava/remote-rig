import Stripe from "stripe";
import { apiError, apiOk } from "@/lib/api/response";
import { getServerEnv } from "@/lib/env";
import {
  hasProcessedStripeEvent,
  markStripeEventProcessed,
} from "@/lib/repositories/billing-ledger";
import {
  fulfillCheckoutSession,
  getStripeClient,
  handleStripeInvoicePaid,
  handleStripeSubscriptionUpdated,
  syncStripeInvoiceRecord,
} from "@/lib/stripe/server";

export async function POST(req: Request) {
  try {
    const webhookSecret = getServerEnv().STRIPE_WEBHOOK_SECRET.trim();
    if (!webhookSecret.startsWith("whsec_")) {
      return apiError(
        "WEBHOOK_SECRET_NOT_CONFIGURED",
        "STRIPE_WEBHOOK_SECRET must start with whsec_... to verify webhooks.",
        400
      );
    }

    const signature = req.headers.get("stripe-signature");
    if (!signature) {
      return apiError("MISSING_SIGNATURE", "Missing stripe-signature header.", 400);
    }

    const rawBody = await req.text();
    const stripe = getStripeClient();

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid webhook signature.";
      return apiError("INVALID_SIGNATURE", msg, 400);
    }

    if (await hasProcessedStripeEvent(event.id)) {
      return apiOk({ received: true, duplicate: true, type: event.type });
    }

    let relatedCustomerId: string | null = null;

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        relatedCustomerId = session.metadata?.customerId ?? null;
        if (
          session.mode === "subscription" ||
          session.payment_status === "paid"
        ) {
          await fulfillCheckoutSession(session);
        }
        break;
      }
      case "invoice.created":
      case "invoice.finalized": {
        const invoice = event.data.object as Stripe.Invoice;
        const synced = await syncStripeInvoiceRecord(invoice);
        relatedCustomerId = synced?.customerId ?? null;
        break;
      }
      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const synced = await syncStripeInvoiceRecord(invoice);
        relatedCustomerId = synced?.customerId ?? null;
        await handleStripeInvoicePaid(invoice);
        break;
      }
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const synced = await syncStripeInvoiceRecord(
          invoice,
          undefined,
          invoice.last_finalization_error?.message ?? "Payment failed"
        );
        relatedCustomerId = synced?.customerId ?? null;
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        relatedCustomerId = subscription.metadata?.customerId ?? null;
        await handleStripeSubscriptionUpdated(subscription);
        break;
      }
      default:
        break;
    }

    await markStripeEventProcessed({
      eventId: event.id,
      type: event.type,
      customerId: relatedCustomerId,
    });

    return apiOk({ received: true, type: event.type });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Webhook processing error.";
    return apiError("WEBHOOK_HANDLER_ERROR", msg, 500);
  }
}
