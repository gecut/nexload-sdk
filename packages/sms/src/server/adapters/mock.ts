import { defineSmsAdapter } from "../../adapter/define.js";
import { mockSmsDescriptor } from "../../adapter/mock-descriptor.js";
import { SmsError } from "../../core/errors.js";
import { maskReceptor } from "../../core/receptor.js";

export type MockSmsScenario = "sent" | "failed" | "throw" | "timeout";

export type MockSentSms = { receptor: string; template: string; mapping: { template: string }; tokens: Record<string, string>; sender?: string };

export type MockSmsAdapterOptions = {
  /** Every accepted message is pushed here. */
  outbox?: MockSentSms[];
  /** Outcome per receptor (`09XXXXXXXXX`). Default `sent`. */
  scenarios?: Record<string, MockSmsScenario>;
};

const REDACTED_KEYS = new Set(["apiKey"]);

function redactValue(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(redactValue);
  if (raw === null || typeof raw !== "object") return raw;

  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, REDACTED_KEYS.has(key) ? "[redacted]" : redactValue(value)]));
}

/** Waits until `signal` aborts, then rejects with its reason: a provider that never answers. */
function hang(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

/** In-memory adapter for development and tests: never calls the network. Replaces `DISABLE_SMS`-style switches. */
export function mockSmsAdapter(options: MockSmsAdapterOptions = {}) {
  const scenarios = options.scenarios ?? {};
  let sequence = 0;

  return defineSmsAdapter(mockSmsDescriptor, {
    async send(ctx) {
      const scenario = scenarios[ctx.receptor] ?? "sent";

      if (scenario === "throw") throw new SmsError("PROVIDER_ERROR", { provider: "mock" });
      if (scenario === "timeout") return hang(ctx.signal);
      if (scenario === "failed") return { status: "failed", failureCode: "INVALID_RECEPTOR" };

      sequence += 1;
      options.outbox?.push({
        receptor: ctx.receptor,
        template: ctx.template.name,
        mapping: { template: ctx.mapping.template },
        tokens: { ...ctx.tokens },
        ...(ctx.sender === undefined ? {} : { sender: ctx.sender }),
      });
      ctx.logger.debug({ event: "sms.mock.recorded", template: ctx.template.name, receptor: maskReceptor(ctx.receptor) }, "Mock SMS recorded");

      return { status: "sent", messageId: `mock-${sequence}`, providerData: { accepted: true } };
    },
    redact: redactValue,
  });
}
