import { money } from "@nexload-sdk/persian";

import type { ParsedCallback, VerifyResult } from "../../adapter/types.js";

import { defineAdapter } from "../../adapter/define.js";
import { mockDescriptor } from "../../adapter/mock-descriptor.js";
import { PaymentError } from "../../core/errors.js";

export type MockScenario = "paid" | "failed" | "cancelled" | "pending" | "timeout" | "mismatch";

export type MockRefundScenario = "succeeded" | "pending" | "failed";

export type MockAdapterOptions = {
  scenarios?: Record<string, MockScenario>;
  /** Keyed by authority (`mock-<attemptId>`). Default `succeeded`. */
  refundScenarios?: Record<string, MockRefundScenario>;
};

const REDACTED_KEYS = new Set(["merchant"]);

function redactValue(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(redactValue);
  if (raw === null || typeof raw !== "object") return raw;

  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, REDACTED_KEYS.has(k) ? "[redacted]" : redactValue(v)]),
  );
}

export function mockAdapter(options: MockAdapterOptions = {}) {
  const scenarios = options.scenarios ?? {};
  const refundScenarios = options.refundScenarios ?? {};
  const verified = new Set<string>();
  const scenarioOf = (attemptId: string): MockScenario => scenarios[attemptId] ?? "paid";

  const outcome = (attemptId: string, amount: ReturnType<typeof money>, authority: string): VerifyResult => {
    switch (scenarioOf(attemptId)) {
      case "paid":
        return { status: "paid", verifiedAmount: amount, refNumber: `ref-${authority}` };
      case "mismatch":
        return { status: "paid", verifiedAmount: money(amount.amount - 1, amount.unit), refNumber: `ref-${authority}` };
      case "failed":
        return { status: "failed", failureCode: "mock-failed" };
      case "cancelled":
        return { status: "cancelled" };
      case "pending":
        return { status: "pending" };
      case "timeout":
        throw new PaymentError("GATEWAY_TIMEOUT");
    }
  };

  return defineAdapter(mockDescriptor, {
    async request(ctx) {
      const authority = `mock-${ctx.attempt.id}`;

      return { authority, redirect: { method: "GET", url: `https://mock.invalid/pay/${authority}` } };
    },
    async verify(ctx) {
      const authority = ctx.attempt.authority ?? `mock-${ctx.attempt.id}`;

      if (verified.has(authority)) return { status: "already-verified", verifiedAmount: ctx.amount, refNumber: `ref-${authority}` };

      const result = outcome(ctx.attempt.id, ctx.amount, authority);

      if (result.status === "paid") verified.add(authority);

      return result;
    },
    async inquiry(ctx) {
      const authority = ctx.attempt.authority ?? `mock-${ctx.attempt.id}`;

      if (verified.has(authority)) return { status: "already-verified", verifiedAmount: ctx.amount, refNumber: `ref-${authority}` };

      return outcome(ctx.attempt.id, ctx.amount, authority);
    },
    async refund(ctx) {
      const authority = ctx.attempt.authority ?? `mock-${ctx.attempt.id}`;
      const status = refundScenarios[authority] ?? "succeeded";

      if (status === "failed") return { status, failureCode: "mock-refund-failed" };
      if (status === "pending") return { status };

      return { status };
    },
    async parseCallback(request): Promise<ParsedCallback> {
      const params = new URL(request.url).searchParams;
      const status = params.get("status");
      const authority = params.get("authority");
      const outcomeHint: ParsedCallback["outcomeHint"] =
        status === "success" ? "success" : status === "cancelled" ? "cancelled" : status === "failed" ? "failed" : "unknown";

      return authority ? { authority, outcomeHint } : { outcomeHint };
    },
    redact: redactValue,
  });
}
