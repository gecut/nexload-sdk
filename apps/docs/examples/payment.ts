import { money } from "@nexload-sdk/persian";
import {
  buildRedirectForm,
  defineAdapter,
  defineAdapterDescriptor,
  isPaymentError,
  mockDescriptor,
  paymentContract,
} from "@nexload-sdk/payment";
import { createInvoice, paymentPlugin, REDISPATCH_TASK_SLUG } from "@nexload-sdk/payment/payload";
import { createPaymentServer, type PaymentWorkerStatus } from "@nexload-sdk/payment/server";
import { mockAdapter } from "@nexload-sdk/payment/server/adapters";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { logger } from "@nexload-sdk/logger";
import { defaultAdminPanelUserAccess, type Payload, type PayloadRequest } from "payload";
import { z } from "zod";

// ============================================================================
// 1. CMS (Payload): owns state, makes no outbound calls
// ============================================================================

export const payment = paymentPlugin({
  sealPublicKey: "<NEXLOAD_SEAL_PUBLIC_KEY, SPKI PEM>",
  serviceToken: "<PAYMENT_SERVICE_TOKEN, at least 32 characters>",
  ownerCollection: "users",
  // Right when staff have a collection of their own. Otherwise check a role.
  isAdmin: (req) => defaultAdminPanelUserAccess({ req }),
  methodTypes: [mockDescriptor],
  cardToCard: { enabled: true },
  receiptUploadCollection: "media",
  // Payload runs them where `jobs.autoRun` names the queue.
  schedules: {
    redispatchEvents: [{ cron: "* * * * *", queue: "payments" }],
    reviewOverdue: [{ cron: "*/10 * * * *", queue: "payments" }],
  },
  onSettled: ({ operation, durationMs, status }) => {
    void [operation.name, durationMs, status];
  },
  events: {
    onInvoicePaid: async ({ invoiceId }) => {
      // Fulfil the order keyed on invoiceId. Delivery is at-least-once.
      void invoiceId;
    },
    onInvoicePaidLate: async ({ payload }) => {
      const { attemptId, cancelQueued } = payload as { attemptId: string; cancelQueued: boolean };

      // With `cancelQueued` the engine asks the provider to cancel. Without it, the money is yours to give back.
      void [attemptId, cancelQueued];
    },
  },
});

/** For a host without `schedules`. */
export const redispatchNow = (cms: Payload) => cms.jobs.queue({ task: REDISPATCH_TASK_SLUG, input: {} } as never);

export async function invoiceForOrder(req: PayloadRequest, orderId: string, customerId: number | string) {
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
  baseURL: "https://cms.example/api",
  basePath: "/operations",
  operations: paymentContract,
  baseInit: { headers: { Authorization: "Bearer <PAYMENT_SERVICE_TOKEN>" } },
});

export const server = createPaymentServer({
  cms,
  sealPrivateKeys: ["<NEXLOAD_SEAL_PRIVATE_KEY, PKCS#8 PEM>"],
  callbackUrl: "https://api.example/payment/callback",
  resultUrl: "https://shop.example/payment/result",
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
    if (!isPaymentError(error)) throw error;

    // After `CMS_TIMEOUT` the page sends the same key again, and after a refusal without a status once more, to get one.
    // It takes a new key when the status says that the attempt has ended, and with the status `verifying` or `paid` it
    // shows the payment instead of a new start.
    return Response.json({ code: error.code, message: error.messageFa, status: error.details?.status }, { status: 409 });
  }
}

export const callbackRoute = (attemptId: string, request: Request) => server.handleCallback(attemptId, request);

// One worker per deployment, made at startup.
const worker = server.worker();

export function startWorker() {
  worker.start();
}

/** For a health check: report it as degraded, not as "not ready". */
export function isWorkerDegraded({ state, runningSince, lastPass }: PaymentWorkerStatus = worker.status()): boolean {
  const isHanging = runningSince !== null && Date.now() - Date.parse(runningSince) > 120_000;

  return state !== "started" || isHanging || lastPass?.outcome === "failure";
}

/** Stops the HTTP server and the workers at the same time, so that they share one grace time. */
export async function shutDown(http: { stop(): Promise<void> }) {
  await Promise.all([http.stop(), worker.stop({ timeoutMs: 20_000 })]);
}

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
    // Nobody has paid. Answer `retryable` while the provider holds money that is not settled.
    return { status: "pending" };
  },
  async parseCallback(request) {
    const authority = new URL(request.url).searchParams.get("authority");

    if (!authority) throw Object.assign(new Error("The callback has no authority"), { code: "AUTHORITY_MISSING" });

    return { authority, outcomeHint: "unknown" };
  },
  redact: () => ({ redacted: true }),
});
