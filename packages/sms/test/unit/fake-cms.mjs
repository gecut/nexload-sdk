import { generateKeyPairSync } from "node:crypto";

import { createSealer } from "@nexload-sdk/seal";

import { isHeldRetryCode, SMS_SEAL_PURPOSE, SmsError, smsContract } from "../../dist/index.js";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

/** Opens the credentials of `fakeProvider`. */
export const privateKey = keys.privateKey;

/** An active provider of the mock adapter. */
export const fakeProvider = {
  providerId: "1",
  providerType: "mock",
  sealedCredentials: await createSealer({ publicKey: keys.publicKey, purpose: SMS_SEAL_PURPOSE }).seal({ apiKey: "mock-secret-key" }),
};

const MAX_TRIES = 3;
/** Claims without a report before a message ends: the default `maxTries` plus 5. */
const CLAIM_LIMIT = MAX_TRIES + 5;
/** Delay before try or held try `count + 1`, with the default options. */
const backoffMs = (count) => Math.min(600_000, 30_000 * 2 ** (count - 1));

/**
 * The four operations of `smsContract` on a queue in memory, for server tests without Payload. It follows the rules of the
 * real handlers with the default options: leases, the claim limit, one claim for a sensitive message, expiry, `released`,
 * backoff, and held codes, which spend no try. Input and output pass the schemas of the contract, so a test cannot rely on a
 * field that CMS never sees.
 *
 * `messages` are rows; missing fields get the values of a queued message. `provider: null` means that none is active. `now` is
 * the clock of CMS. `rows` holds the messages and the records of immediate sends, `calls` counts the calls of each operation,
 * and `fail(name, error, times)` makes the next `times` calls of one operation reject.
 */
export function createFakeCms({ messages = [], provider = fakeProvider, now = Date.now } = {}) {
  const rows = messages.map((message, index) => ({
    id: String(index + 1),
    receptor: "09121234567",
    template: "notice",
    tokens: { token: "A" },
    sensitive: false,
    mode: "queued",
    status: "queued",
    tries: 0,
    heldTries: 0,
    claims: 0,
    claimedAt: null,
    nextAttemptAt: now(),
    expiresAt: null,
    lastError: null,
    ...message,
  }));
  const calls = Object.fromEntries(Object.keys(smsContract.sms).map((name) => [name, 0]));
  const failures = {};
  const end = (row, fields) => Object.assign(row, { nextAttemptAt: null, ...(row.sensitive ? { tokens: null } : {}), ...fields });
  const queue = (row, at, fields) =>
    row.expiresAt === null || at <= row.expiresAt
      ? Object.assign(row, { status: "queued", claims: 0, claimedAt: null, nextAttemptAt: at, ...fields })
      : end(row, { status: "failed", lastError: "EXPIRED" });

  const handlers = {
    claimMessages({ limit, leaseMs }) {
      const time = now();
      const lost = (row) => row.status === "claimed" && Date.parse(row.claimedAt) < time - leaseMs;

      for (const row of rows) {
        if (row.status !== "queued" && !lost(row)) continue;

        if (row.expiresAt !== null && row.expiresAt <= time) end(row, { status: "failed", lastError: "EXPIRED" });
        else if (lost(row) && (row.sensitive || row.claims >= CLAIM_LIMIT)) end(row, { status: "failed", lastError: "CLAIM_LIMIT" });
      }

      if (provider === null) return { provider: null, messages: [] };

      const due = rows.filter((row) => (row.status === "queued" && row.nextAttemptAt <= time) || lost(row)).sort((a, b) => a.nextAttemptAt - b.nextAttemptAt);

      return {
        provider,
        messages: due.slice(0, limit).map((row) => {
          Object.assign(row, { status: "claimed", claims: row.claims + 1, claimedAt: new Date(time).toISOString() });

          return {
            messageId: row.id,
            template: row.template,
            receptor: row.receptor,
            tokens: row.tokens,
            claimedAt: row.claimedAt,
            ...(row.expiresAt === null ? {} : { expiresInMs: row.expiresAt - time }),
          };
        }),
      };
    },

    reportMessage({ messageId, claimedAt, result }) {
      const time = now();
      const row = rows.find((candidate) => candidate.id === messageId);

      if (!row) throw new SmsError("MESSAGE_NOT_FOUND");
      if (row.status !== "claimed" || row.claimedAt !== claimedAt) return { status: row.status };

      if (result.outcome === "released") {
        queue(row, time);
      } else if (result.outcome === "retry" && isHeldRetryCode(result.code)) {
        row.heldTries += 1;
        queue(row, time + backoffMs(row.heldTries), { lastError: result.code });
      } else {
        row.tries += 1;

        if (result.outcome === "sent") end(row, { status: "sent", heldTries: 0, lastError: null, providerMessageId: result.providerMessageId ?? null, providerData: result.providerData ?? null });
        else if (result.outcome === "retry" && row.tries < MAX_TRIES) queue(row, time + backoffMs(row.tries), { lastError: result.code });
        else end(row, { status: "failed", lastError: result.code });
      }

      return { status: row.status };
    },

    getActiveProvider() {
      if (provider === null) throw new SmsError("NO_ACTIVE_PROVIDER");

      return provider;
    },

    recordImmediate({ template, receptor, tokens, result }) {
      const id = String(rows.length + 1);

      rows.push({
        id,
        template,
        receptor,
        tokens,
        mode: "immediate",
        status: result.outcome,
        lastError: result.outcome === "failed" ? result.code : null,
        providerMessageId: result.providerMessageId ?? null,
      });

      return { messageId: id };
    },
  };

  const sms = Object.fromEntries(
    Object.entries(handlers).map(([name, handler]) => [
      name,
      async (input) => {
        const operation = smsContract.sms[name];

        calls[name] += 1;

        const failure = failures[name];

        if (failure?.times > 0) {
          failure.times -= 1;
          throw failure.error;
        }

        return operation.output.parse(handler(operation.input.parse(input)));
      },
    ]),
  );

  return {
    sms,
    rows,
    calls,
    fail(name, error, times = 1) {
      failures[name] = { error, times };
    },
  };
}
