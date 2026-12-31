import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";
import type { PrivateKeyInput } from "@nexload-sdk/seal/open";

import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";
import { createOpener } from "@nexload-sdk/seal/open";

import type { ConnectionTestResult, EligibilityResult, InvoiceItem, PaymentAdapter, Redirect, RequestResult } from "../adapter/types.js";
import type { ConnectionTestInput } from "../contract/connection-test.js";
import type { AttemptStatus, InvoiceStatus } from "../core/status.js";

import { isPaymentError, PaymentError, type PaymentErrorCode } from "../core/errors.js";
import { PAYMENT_SEAL_PURPOSE } from "../core/seal.js";
import { createCallbackHandler } from "./callback.js";
import { createConnectionTester, createConnectionTestHandler } from "./connection-test.js";
import { cmsCaller, contextFor, credentialsFor, isTimeout, type PaymentCmsClient, type ServerRuntime, withDeadline } from "./runtime.js";
import { createWorker, type PaymentWorker, type WorkerOptions } from "./worker.js";

const CARD_TO_CARD_TYPE = "card-to-card";

export type Customer = { mobile: string; nationalCode?: string };

export type PaymentServerOptions = {
  /** Operations client for `paymentContract`, sending the service token on every call. */
  cms: PaymentCmsClient;
  sealPrivateKeys: PrivateKeyInput[];
  /** Base of the provider return URL; each attempt returns to `<callbackUrl>/<attemptId>`. */
  callbackUrl: string;
  /**
   * Host page the browser lands on after a callback, with `attemptId` and `status` query parameters. `late=1` comes with
   * `status=paid` when the invoice could not take the payment any more, so the customer is owed a refund.
   */
  resultUrl: string;
  adapters: PaymentAdapter[];
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for a provider `request`, `verify`, `inquiry` or task, and for reading and parsing a callback. Default 15 s. */
  adapterTimeoutMs?: number;
  /** Deadline for a provider eligibility check while listing. Default 5 s. */
  eligibilityTimeoutMs?: number;
  /**
   * Deadline for each call to CMS. Default 10 s. A call that runs out of time throws `CMS_TIMEOUT`, and CMS may still
   * have done it: repeat a `start` with the same key. A callback answers `pending`.
   */
  cmsTimeoutMs?: number;
  /**
   * The token that `paymentPlugin` has as `serviceToken`. Only `handleConnectionTest` needs it: CMS sends it there, and
   * without it that route answers 503.
   */
  serviceToken?: string;
};

export type ListedMethod = {
  methodId: string;
  type: string;
  title: string;
  logoUrl?: string | undefined;
  adjustment: { percent: number; amount: Money };
  payable: Money;
  requiresItems: boolean;
  eligibilityCheck: boolean;
  mode: "sandbox" | "live";
  /** False when no adapter is registered here for the type, or when the provider's eligibility check said no, failed or timed out. */
  available: boolean;
  /**
   * What the provider said in its eligibility check, when there was one. Show `title` and `description` to the customer
   * as text. `reason` says why the answer was no, such as `MOBILE_REQUIRED`; it is missing when the check failed.
   */
  eligibility?: { title?: string; description?: string; reason?: string };
};

export type ListMethodsResult = {
  invoice: { id: string; amount: Money; status: InvoiceStatus; hasItems: boolean };
  methods: ListedMethod[];
};

/** `ownerId` must come from the authenticated session, never from the request body. */
export type ListMethodsInput = { invoiceId: string; ownerId: string; customer?: Customer };

/** `ownerId` must come from the authenticated session, never from the request body. */
export type StartInput = {
  invoiceId: string;
  methodId: string;
  ownerId: string;
  idempotencyKey: string;
  expectedPayable: Money;
  customer?: Customer;
};

export type StartResult =
  | { kind: "redirect"; attemptId: string; redirect: Redirect }
  | { kind: "card-to-card"; attemptId: string; card: { number: string; holderName: string; bankName: string }; payable: Money }
  /** A repeated start of a card-to-card attempt the customer already submitted: no card details. */
  | { kind: "awaiting-review"; attemptId: string; payable: Money };

/** `ownerId` must come from the authenticated session, never from the request body. */
export type SubmitCardToCardInput = {
  attemptId: string;
  ownerId: string;
  trackingCode: string;
  payerCardLast4: string;
  paidAt: string;
  receiptId?: string;
};

/** `ownerId` must come from the authenticated session, never from the request body. */
export type WithdrawCardToCardInput = { attemptId: string; ownerId: string };

export type PaymentServer = {
  listMethods(input: ListMethodsInput): Promise<ListMethodsResult>;
  start(input: StartInput): Promise<StartResult>;
  handleCallback(attemptId: string, request: Request): Promise<Response>;
  submitCardToCard(input: SubmitCardToCardInput): Promise<{ status: AttemptStatus }>;
  withdrawCardToCard(input: WithdrawCardToCardInput): Promise<{ status: AttemptStatus }>;
  /**
   * Asks a provider whether it accepts credentials, sealed as CMS holds them. No attempt is made and no money moves. It
   * never throws. For a host that has its own way to call it; `handleConnectionTest` is the route for CMS.
   */
  testConnection(input: ConnectionTestInput): Promise<ConnectionTestResult>;
  /**
   * The route that the "Test connection" button of the admin panel reaches through CMS (`paymentPlugin({ connectionTest })`).
   * Mount it for `POST`. It answers 401 without the service token.
   */
  handleConnectionTest(request: Request): Promise<Response>;
  /** The reconciler and task worker (spec 7.6). It does nothing until `start()`; run one per deployment. */
  worker(options?: WorkerOptions): PaymentWorker;
};

type StartedAttempt = {
  attemptId: string;
  payable: Money;
  methodType: string;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
  items?: InvoiceItem[] | undefined;
  ref?: { type: string; id: string } | undefined;
};

function adapterRegistry(adapters: readonly PaymentAdapter[]): Map<string, PaymentAdapter> {
  const registry = new Map<string, PaymentAdapter>();

  for (const adapter of adapters) {
    const { type } = adapter.descriptor;

    if (registry.has(type)) throw new Error(`createPaymentServer: adapter type "${type}" is registered twice`);
    registry.set(type, adapter);
  }

  return registry;
}

function assertUrl(name: string, value: string): void {
  if (!URL.canParse(value)) throw new TypeError(`createPaymentServer: ${name} must be an absolute URL`);
}

/** The longest delay that a timer holds; a longer one, NaN and a negative one fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function deadline(name: string, value: number | undefined, fallback: number): number {
  const ms = value ?? fallback;

  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_TIMER_MS) {
    throw new RangeError(`createPaymentServer: ${name} must be a number of milliseconds above 0 and at most ${MAX_TIMER_MS}; got ${String(ms)}`);
  }

  return ms;
}

const MIN_SERVICE_TOKEN_LENGTH = 32;

/** The rule of `paymentPlugin`. An empty variable of the environment must not become a token that anyone can send. */
function assertServiceToken(token: string | undefined): void {
  if (token !== undefined && (typeof token !== "string" || token.length < MIN_SERVICE_TOKEN_LENGTH)) {
    throw new TypeError(`createPaymentServer: serviceToken must have at least ${MIN_SERVICE_TOKEN_LENGTH} characters`);
  }
}

/** The texts of an eligibility answer, without what the adapter left out. */
function eligibilityTexts({ title, description, reason }: EligibilityResult): Pick<ListedMethod, "eligibility"> {
  const texts = Object.fromEntries(Object.entries({ title, description, reason }).filter(([, text]) => typeof text === "string" && text !== ""));

  return Object.keys(texts).length > 0 ? { eligibility: texts } : {};
}

/**
 * The API side of the payment engine (spec 4, 7.1 to 7.3, 7.6). It reaches CMS only through the
 * `paymentContract` operations client, opens sealed credentials in memory and talks to providers
 * through the registered adapters.
 */
export function createPaymentServer(options: PaymentServerOptions): PaymentServer {
  assertUrl("callbackUrl", options.callbackUrl);
  assertUrl("resultUrl", options.resultUrl);
  assertServiceToken(options.serviceToken);

  const cmsTimeoutMs = deadline("cmsTimeoutMs", options.cmsTimeoutMs, 10_000);
  const runtime: ServerRuntime = {
    cms: options.cms.payment,
    callCms: cmsCaller(cmsTimeoutMs),
    adapters: adapterRegistry(options.adapters),
    credentials: createOpener({ privateKeys: options.sealPrivateKeys, purpose: PAYMENT_SEAL_PURPOSE, cacheTtlMs: options.credentialsTtlMs ?? 60_000 }),
    callbackUrl: options.callbackUrl,
    resultUrl: options.resultUrl,
    log: options.logger.child({ module: "payment.server" }),
    fetch: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    adapterTimeoutMs: deadline("adapterTimeoutMs", options.adapterTimeoutMs, 15_000),
    eligibilityTimeoutMs: deadline("eligibilityTimeoutMs", options.eligibilityTimeoutMs, 5_000),
    cmsTimeoutMs,
  };

  /**
   * Fails an attempt API cannot continue. `refused` means that the attempt is no longer `created`: another start with
   * its key moved it, and the caller decides what to answer. Any other CMS failure is logged and swallowed
   * (`unrecorded`): the reconciler expires a `created` attempt.
   */
  async function failAttempt(attemptId: string, code: string): Promise<"failed" | "refused" | "unrecorded"> {
    try {
      await runtime.callCms((signal) => runtime.cms.failAttempt({ attemptId, code }, { signal }));

      return "failed";
    } catch (error) {
      if (isPaymentError(error) && error.code === "INVALID_TRANSITION") return "refused";

      runtime.log.error({ event: "payment.attempt.fail_unrecorded", err: error, attemptId, code }, "Could not record the attempt failure");

      return "unrecorded";
    }
  }

  async function checkEligibility(
    method: Omit<ListedMethod, "available">,
    sealed: string | null,
    input: ListMethodsInput,
  ): Promise<Pick<ListedMethod, "available" | "eligibility">> {
    const adapter = runtime.adapters.get(method.type);
    const startedAt = Date.now();

    try {
      if (!adapter?.eligibility) throw new PaymentError("METHOD_UNAVAILABLE", { methodId: method.methodId, reason: "no-eligibility-adapter" });

      const credentials = await credentialsFor(runtime, adapter, sealed);
      const check = adapter.eligibility.bind(adapter);
      // No attempt exists while listing; the adapter gets the invoice's payable amount for this method.
      const result = await withDeadline(runtime.eligibilityTimeoutMs, (signal) =>
        check(contextFor(runtime, adapter, { credentials, mode: method.mode, attempt: { id: "" }, amount: method.payable, customer: input.customer }, signal)),
      );

      return { available: result.eligible, ...eligibilityTexts(result) };
    } catch (error) {
      // Handled: the method is shown as unavailable instead of failing the whole list (spec 7.1).
      runtime.log.warn(
        {
          event: "payment.eligibility.check_failed",
          error: adapterErrorFields(error),
          invoiceId: input.invoiceId,
          methodId: method.methodId,
          provider: method.type,
          durationMs: Date.now() - startedAt,
          outcome: "failure",
        },
        "Eligibility check failed; method shown as unavailable",
      );

      return { available: false };
    }
  }

  async function listMethods(input: ListMethodsInput): Promise<ListMethodsResult> {
    const listed = await runtime.callCms((signal) => runtime.cms.listMethods({ invoiceId: input.invoiceId, ownerId: input.ownerId }, { signal }));
    const hasAdapter = (type: string) => type === CARD_TO_CARD_TYPE || runtime.adapters.has(type);
    const methods = await Promise.all(
      listed.methods.map(async ({ sealedCredentials, ...method }) => ({
        ...method,
        ...(hasAdapter(method.type) && method.eligibilityCheck ? await checkEligibility(method, sealedCredentials, input) : { available: hasAdapter(method.type) }),
      })),
    );
    const missing = [...new Set(methods.map((method) => method.type).filter((type) => !hasAdapter(type)))];

    if (missing.length > 0) {
      runtime.log.warn(
        { event: "payment.method.adapter_missing", invoiceId: input.invoiceId, providers: missing },
        "CMS lists methods whose type has no adapter here; shown as unavailable",
      );
    }

    return { invoice: listed.invoice, methods };
  }

  /** Starts the attempt in CMS, or reads the one that this key started. */
  function startInCms({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable }: StartInput) {
    // `customer` is not sent: only the provider adapter needs it, and CMS ignores it.
    return runtime.callCms((signal) => runtime.cms.startAttempt({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable }, { signal }));
  }

  /**
   * The answer for a start that lost to another one with its key, read through the idempotent `startAttempt`: the
   * redirect that one attached, if it is still open. When its customer is back already this throws `INVALID_TRANSITION`
   * with the status, as a repeated start does, so that the host does not take a new key and start a second payment.
   */
  async function racedStart(started: StartedAttempt, input: StartInput): Promise<StartResult | undefined> {
    const { attemptId, methodType: provider } = started;
    const { status, redirect } = await startInCms(input);

    if (status === "verifying" || status === "paid") throw new PaymentError("INVALID_TRANSITION", { attemptId, status });
    if (status !== "redirected" || !redirect) return undefined;

    runtime.log.warn(
      { event: "payment.attempt.start_raced", attemptId, provider, outcome: "retry" },
      "Concurrent start attached first; returning its stored redirect (a provider payment requested here is left unused)",
    );

    return { kind: "redirect", attemptId, redirect };
  }

  /** Gives up a start with `refusal`: fails the attempt and throws, unless another start with the key attached a redirect first. */
  async function giveUp(started: StartedAttempt, input: StartInput, refusal: PaymentError): Promise<StartResult> {
    const raced = (await failAttempt(started.attemptId, refusal.code)) === "refused" ? await racedStart(started, input) : undefined;

    if (!raced) throw refusal;

    return raced;
  }

  /** Opens the credentials, asks the provider for a payment and attaches its authority (spec 7.2 steps 3 to 5). */
  async function requestRedirect(started: StartedAttempt, input: StartInput): Promise<StartResult> {
    const { customer } = input;
    const { attemptId, methodType: provider } = started;
    const adapter = runtime.adapters.get(provider);

    if (!adapter) return giveUp(started, input, new PaymentError("METHOD_UNAVAILABLE", { attemptId, reason: "no-adapter" }));

    let credentials: Record<string, unknown>;

    try {
      credentials = await credentialsFor(runtime, adapter, started.sealedCredentials);
      if (started.mode === "live" && adapter.descriptor.testCredentials?.(credentials) === true) {
        throw new PaymentError("TEST_CREDENTIALS_IN_LIVE", { attemptId });
      }
    } catch (error) {
      // Handled by failing the attempt; the refusal goes back to the caller.
      // A non-payment error (for example a decrypt failure) may quote secret material: neither its message nor cause leaves.
      return giveUp(started, input, isPaymentError(error) ? error : new PaymentError("INVALID_CREDENTIALS", { attemptId }));
    }

    const startedAt = Date.now();
    let requested: RequestResult;

    try {
      requested = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
        adapter.request(
          contextFor(
            runtime,
            adapter,
            {
              credentials,
              mode: started.mode,
              attempt: { id: attemptId },
              amount: started.payable,
              invoice: { id: input.invoiceId, ...(started.ref ? { ref: started.ref } : {}) },
              items: started.items,
              customer,
            },
            signal,
          ),
        ),
      );
    } catch (error) {
      const code: PaymentErrorCode = isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR";

      // Handled: no redirect was issued here, so no money moved; the attempt fails and the customer may start again with a new key.
      runtime.log.warn(
        { event: "payment.provider.request_failed", error: adapterErrorFields(error), attemptId, provider, code, durationMs: Date.now() - startedAt, outcome: "failure" },
        "Provider payment request failed",
      );

      return giveUp(started, input, new PaymentError(code, { attemptId }, { cause: error }));
    }

    // If this fails, the customer never gets the redirect: a new start with the same key continues, or the reconciler
    // ends the attempt. After `CMS_TIMEOUT` the redirect may be stored, and the new start then returns it.
    try {
      await runtime.callCms((signal) =>
        runtime.cms.attachAuthority(
          {
            attemptId,
            authority: requested.authority,
            redirect: requested.redirect,
            ...(requested.providerRef === undefined ? {} : { providerRef: requested.providerRef }),
          },
          { signal },
        ),
      );
    } catch (error) {
      if (!isPaymentError(error) || error.code !== "INVALID_TRANSITION") throw error;

      // A concurrent start with the same key attached first: answer with the redirect it stored, so both callers get one.
      const raced = await racedStart(started, input);

      if (!raced) throw error;

      return raced;
    }
    runtime.log.info(
      { event: "payment.attempt.redirected", attemptId, provider, durationMs: Date.now() - startedAt, outcome: "success" },
      "Payment attempt redirected to the provider",
    );

    return { kind: "redirect", attemptId, redirect: requested.redirect };
  }

  async function start(input: StartInput): Promise<StartResult> {
    const started = await startInCms(input);
    const { attemptId } = started;

    if (started.methodType === CARD_TO_CARD_TYPE) {
      // Card details go out only while the attempt is `created`; a submitted one reports its status,
      // and any other status (rejected, cancelled, paid, ...) is refused.
      if (started.status === "awaiting-review") return { kind: "awaiting-review", attemptId, payable: started.payable };
      if (started.status !== "created") throw new PaymentError("INVALID_TRANSITION", { attemptId, status: started.status });
      if (!started.card) {
        await failAttempt(attemptId, "METHOD_UNAVAILABLE");
        throw new PaymentError("METHOD_UNAVAILABLE", { attemptId, reason: "no-card" });
      }

      return { kind: "card-to-card", attemptId, card: started.card, payable: started.payable };
    }
    // A repeated start of an attempt still at the provider returns its redirect without a new provider call.
    // Any later status (paid, failed, verifying, ...) must never send the customer back with a stale authority.
    if (started.status === "redirected" && started.redirect) return { kind: "redirect", attemptId, redirect: started.redirect };
    if (started.status !== "created") throw new PaymentError("INVALID_TRANSITION", { attemptId, status: started.status });

    return requestRedirect(started, input);
  }

  const testConnection = createConnectionTester(runtime);

  return {
    listMethods,
    start,
    handleCallback: createCallbackHandler(runtime),
    submitCardToCard: (input) => runtime.callCms((signal) => runtime.cms.submitCardToCard(input, { signal })),
    withdrawCardToCard: (input) => runtime.callCms((signal) => runtime.cms.withdrawCardToCard(input, { signal })),
    testConnection,
    handleConnectionTest: createConnectionTestHandler(runtime, options.serviceToken, testConnection),
    worker: createWorker(runtime),
  };
}
