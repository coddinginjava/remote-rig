import { apiError, apiOk } from "@/lib/api/response";
import { AuthError, requireApiAuth } from "@/lib/auth/server";
import {
  getItemizedInvoiceDetail,
  StripeServiceError,
} from "@/lib/stripe/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ invoiceId: string }> }
) {
  try {
    const ctx = await requireApiAuth([
      "customer_billing_admin",
      "platform_admin",
    ]);
    const { invoiceId } = await params;

    const detail = await getItemizedInvoiceDetail({
      customer: ctx.customer,
      invoiceId,
    });
    if (!detail) {
      return apiError("INVOICE_NOT_FOUND", "Invoice not found for this tenant.", 404);
    }

    return apiOk(detail);
  } catch (err) {
    if (err instanceof AuthError) {
      return apiError(err.code, err.message, err.status);
    }
    if (err instanceof StripeServiceError) {
      return apiError(err.code, err.message, err.status);
    }
    return apiError("INTERNAL_ERROR", "Failed to load itemized invoice detail.", 500);
  }
}
