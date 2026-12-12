import { money } from "@nexload-sdk/persian";
import {
  buildRedirectForm,
  defineAdapter,
  defineAdapterDescriptor,
  isPaymentError,
  mockDescriptor,
  paymentContract,
} from "@nexload-sdk/payment";
import { createInvoice, paymentPlugin } from "@nexload-sdk/payment/payload";
import { createPaymentServer } from "@nexload-sdk/payment/server";
import { mockAdapter } from "@nexload-sdk/payment/server/adapters";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { logger } from "@nexload-sdk/logger";
import type { PayloadRequest } from "payload";
import { z } from "zod";

// ============================================================================
// 1. CMS (Payload): owns state, makes no outbound calls
// ============================================================================

export const payment = paymentPlugin({
  sealPublicKey: { keyId: "k1", publicKey: "<PAYMENT_SEAL_PUBLIC_KEY>" },
  serviceToken: "<PAYMENT_SERVICE_TOKEN, at least 32 characters>",
  ownerCollection: "users",
  isAdmin: (req) => Boolean((req.user as { roles?: string[] } | null)?.roles?.includes("admin")),
  methodTypes: [mockDescriptor],
  cardToCard: { enabled: true },
  receiptUploadCollection: "media",
  events: {
    onInvoicePaid: async ({ invoiceId }) => {
      // Fulfil the order keyed on invoiceId. Delivery is at-least-once.
      void invoiceId;
    },
  },
});

export async function invoiceForOrder(req: PayloadRequest, orderId: string, customerId: string) {
  return createInvoice(req, {
    ref: { type: "order", id: orderId },
    owner: customerId,
    amount: money(250_000, "IRT"),
    items: [{ id: "sku-1", title: "T-shirt", quantity: 1, unitPrice: money(250_000, "IRT") }],
  });
}

// ============================================================================
// 2. API service: the only side that talks to providers
// ============================================================================

const cms = createOperationsClient({
  baseURL: "https://cms.example.com",
  basePath: "/api/operations",
  operations: paymentContract,
  baseInit: { headers: { Authorization: "Bearer <PAYMENT_SERVICE_TOKEN>" } },
});

export const server = createPaymentServer({
  cms,
  sealPrivateKeys: [{ keyId: "k1", privateKey: "<PAYMENT_SEAL_PRIVATE_KEY>" }],
  callbackUrl: "https://api.example.com/payment/callback",
  resultUrl: "https://shop.example.com/payment/result",
  adapters: [mockAdapter()],
  logger,
});

export async function startRoute(invoiceId: string, methodId: string, ownerId: string, idempotencyKey: string) {
  const { methods } = await server.listMethods({ invoiceId, ownerId });
  const method = methods.find((m) => m.methodId === methodId);
  if (!method?.available) return new Response(null, { status: 400 });

  try {
    const result = await server.start({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable: method.payable });

    if (result.kind === "redirect") {
      if (result.redirect.method === "GET") return Response.redirect(result.redirect.url, 303);

      return new Response(buildRedirectForm(result.redirect), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    return Response.json(result);
  } catch (error) {
    if (isPaymentError(error) && error.code === "PRICE_CHANGED") return Response.json({ code: error.code }, { status: 409 });
    throw error;
  }
}

export const callbackRoute = (attemptId: string, request: Request) => server.handleCallback(attemptId, request);

// ============================================================================
// 3. A custom adapter: descriptor (CMS + API) and implementation (API only)
// ============================================================================

export const exampleDescriptor = defineAdapterDescriptor({
  type: "example",
  unit: "IRR",
  credentials: z.object({ merchant: z.string().min(1) }),
  capabilities: { inquiry: true },
  timing: { verifyDeadlineMs: 600_000, reconcileAfterMs: 60_000 },
  requiresItems: false,
});

export const exampleAdapter = defineAdapter(exampleDescriptor, {
  async request() {
    return { authority: "A-1", redirect: { method: "GET", url: "https://gateway.example/pay/A-1" } };
  },
  async verify(ctx) {
    return { status: "paid", verifiedAmount: ctx.amount, refNumber: "R-1" };
  },
  async inquiry() {
    return { status: "pending" };
  },
  async parseCallback(request) {
    const url = new URL(request.url);

    return { authority: url.searchParams.get("authority") ?? undefined, outcomeHint: "unknown" };
  },
  redact: () => ({ redacted: true }),
});
