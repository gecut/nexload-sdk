import { logger } from "@nexload-sdk/logger";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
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
import { enqueueSms, smsPlugin } from "@nexload-sdk/sms/payload";
import { createSmsServer } from "@nexload-sdk/sms/server";
import { kavenegarAdapter, melipayamakAdapter } from "@nexload-sdk/sms/server/adapters";
import type { PayloadRequest } from "payload";
import { z } from "zod";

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
});

export async function notifyAdmin(req: PayloadRequest, orderNumber: string) {
  const result = await enqueueSms(req, { template: "admin-new-order", to: "09121234567", tokens: { token: orderNumber } });

  if (!result.queued) logger.warn({ event: "example.sms.not_queued", reason: result.reason }, "SMS not queued");
}

// ============================================================================
// 3. API service: the only side that talks to providers
// ============================================================================

const cms = createOperationsClient({
  baseURL: "https://cms.example.com",
  basePath: "/api/operations",
  operations: smsContract,
  baseInit: { headers: { Authorization: "Bearer <SMS_SERVICE_TOKEN>" } },
});

export const server = createSmsServer({
  cms,
  sealPrivateKeys: ["<NEXLOAD_SEAL_PRIVATE_KEY, PKCS#8 PEM>"],
  adapters: [kavenegarAdapter, melipayamakAdapter],
  templates,
  logger,
});

export const worker = server.worker({ intervalMs: 10_000 });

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
