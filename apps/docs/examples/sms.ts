import { logger } from "@nexload-sdk/logger";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";
import {
  defineSmsAdapter,
  defineSmsAdapterDescriptor,
  defineSmsTemplates,
  isSmsError,
  kavenegarDescriptor,
  maskReceptor,
  melipayamakDescriptor,
  smsContract,
} from "@nexload-sdk/sms";
import { enqueueSms, purgeSmsMessages, smsPlugin } from "@nexload-sdk/sms/payload";
import { createSmsServer } from "@nexload-sdk/sms/server";
import { kavenegarAdapter, melipayamakAdapter } from "@nexload-sdk/sms/server/adapters";
import type { PayloadRequest, TaskConfig } from "payload";
import * as z from "zod";

// ============================================================================
// 1. Templates: one module imported by CMS and API (descriptors only)
// ============================================================================

export const templates = defineSmsTemplates([kavenegarDescriptor, melipayamakDescriptor], {
  otp: {
    tokens: ["token"],
    sensitive: true,
    providers: { kavenegar: { pattern: "otp" }, melipayamak: { bodyId: 123_456 } },
  },
  "admin-new-order": {
    tokens: ["token", "token10"],
    optional: ["token10"],
    providers: { kavenegar: { pattern: "admin-new-order" }, melipayamak: { bodyId: 123_457 } },
  },
});

declare module "@nexload-sdk/sms" {
  interface SmsRegister {
    templates: typeof templates;
  }
}

// ============================================================================
// 2. CMS (Payload): owns providers, queue and log, makes no outbound calls
// ============================================================================

export const sms = smsPlugin({
  sealPublicKey: "<NEXLOAD_SEAL_PUBLIC_KEY, SPKI PEM>",
  serviceToken: "<SMS_SERVICE_TOKEN, at least 32 characters>",
  isAdmin: (req) => Boolean((req.user as { roles?: string[] } | null)?.roles?.includes("admin")),
  providerTypes: [kavenegarDescriptor, melipayamakDescriptor],
  templates,
  // Finished messages older than this go when the host calls `purgeSmsMessages`. Off by default.
  retention: { sentMs: 30 * 86_400_000, failedMs: 90 * 86_400_000 },
});

/** The key makes a second run of the hook queue nothing. */
export async function notifyAdmin(req: PayloadRequest, orderNumber: string) {
  const result = await enqueueSms(
    req,
    { template: "admin-new-order", to: "09121234567", tokens: { token: orderNumber } },
    { idempotencyKey: `order:${orderNumber}:created` },
  );

  if (!result.queued && result.reason !== "duplicate") logger.warn({ event: "example.sms.not_queued", reason: result.reason }, "SMS not queued");
}

/** A nightly job of the host. Nothing else deletes messages. */
export const purgeSms: TaskConfig = {
  slug: "purge-sms",
  schedule: [{ cron: "20 3 * * *", queue: "nightly" }],
  handler: async ({ req }) => {
    let result;

    do result = await purgeSmsMessages(req);
    while (result.more);

    return { output: {} };
  },
};

/** A refused provider write is an `APIError`; its `cause` is the `SmsError`. */
export function refusalCode(error: unknown): string | undefined {
  return error instanceof Error && isSmsError(error.cause) ? error.cause.code : undefined;
}

// ============================================================================
// 3. API service: the only side that talks to providers
// ============================================================================

const cms = createOperationsClient({
  baseURL: "https://cms.example.com/api", // with Payload's API route
  basePath: "/operations",
  operations: smsContract,
  baseInit: { headers: { Authorization: "Bearer <SMS_SERVICE_TOKEN>" } },
  plugins: [timeoutPlugin({ timeout: 5_000 })],
});

export const server = createSmsServer({
  cms,
  sealPrivateKeys: ["<NEXLOAD_SEAL_PRIVATE_KEY, PKCS#8 PEM>"],
  adapters: [kavenegarAdapter, melipayamakAdapter],
  templates,
  logger,
});

// One object for the whole process: it holds the results that CMS did not take.
export const worker = server.worker({ intervalMs: 10_000 });

/** For a health check: a pass that has run longer than two minutes hangs. */
export function workerIsHealthy() {
  const { runningSince } = worker.status();

  return runningSince === null || Date.now() - Date.parse(runningSince) < 120_000;
}

/** The container is killed 30 s after SIGTERM. Other workers of the process stop in the same `Promise.all`. */
export async function shutdown(http: { stop(): Promise<void> }) {
  await Promise.all([http.stop(), worker.stop({ timeoutMs: 20_000 })]);
  await server.flush();
}

export async function sendOtp(phone: string, code: string) {
  try {
    await server.sendNow({ template: "otp", to: phone, tokens: { token: code } });
  } catch (error) {
    if (isSmsError(error)) logger.warn({ event: "example.otp.failed", code: error.code, receptor: maskReceptor(phone) }, "OTP not sent");
    throw error;
  }
}

// ============================================================================
// 4. A custom adapter: descriptor (CMS + API) and implementation (API only)
// ============================================================================

export const exampleDescriptor = defineSmsAdapterDescriptor({
  type: "example",
  credentials: z.object({ apiKey: z.string().min(1) }),
  mapping: z.object({ template: z.string().min(1) }),
});

export const exampleAdapter = defineSmsAdapter(exampleDescriptor, {
  async send(ctx) {
    const response = await ctx.fetch("https://sms.example/send", {
      method: "POST",
      signal: ctx.signal,
      headers: { Authorization: `Bearer ${ctx.credentials.apiKey}` },
      body: JSON.stringify({ to: ctx.receptor, template: ctx.mapping.template, tokens: ctx.tokens }),
    });

    if (response.status === 422) return { status: "failed", failureCode: "INVALID_RECEPTOR" };
    if (!response.ok) throw new Error("provider unavailable");

    const body = (await response.json()) as { id: string };

    return { status: "sent", messageId: body.id };
  },
  redact: (raw) => ({ redacted: typeof raw === "object" }),
});
