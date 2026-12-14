# `@nexload-sdk/seal` Implementation Plan

> **For agentic workers:** Execute this plan task by task, in order. Steps use checkbox (`- [ ]`) syntax for
> tracking. Each task ends with a verification command and a commit. Do not start a task before the previous
> task's verification passes. You have no memory of the conversation that produced this plan: everything you need
> is in this file, the spec it links, and the repository.

**Goal:** Ship `@nexload-sdk/seal`, a small shared package that seals JSON values to a project public key (JWE
compact, `ECDH-ES` + `A256GCM`, X25519, via `jose`) so only the private-key holder can open them, plus a reusable
Payload sealed-credentials field and its admin component. Payment and sms will consume it later.

**Architecture:** Scoped factories with a capability split. `createSealer({ publicKey, purpose })` (entry `.`,
runs in CMS, browser and API) seals and checks headers. `createOpener({ privateKeys, purpose, cacheTtlMs })`
(entry `./open`, API only) opens, picks the key by `kid`, enforces `purpose`, and caches plaintext in memory.
`sealedCredentialsField(options)` (entry `./payload`, CMS) returns Payload fields plus `beforeChange` /
`afterRead` hooks; `SealedCredentialsField` (entry `./payload/client`, admin panel) validates with zod rebuilt from
JSON Schema and seals in the browser. No entry except `./open` contains the open path.

**Tech Stack:** TypeScript, ESM only, `@nexload-sdk/bundler` (`createBundler(..., false)`, platform `neutral`),
`jose ^6.3.1`, Payload `>=3.85.0 <4.0.0` (types + `APIError`), `@payloadcms/ui`, React 19, Zod 4
(`z.toJSONSchema`, `z.fromJSONSchema`). Tests: `node:test` against `dist/`.

**Spec:** [`docs/superpowers/specs/2026-12-14-seal-design.md`](../specs/2026-12-14-seal-design.md). Read it fully
before Task 1.

**Out of scope:** migrating `@nexload-sdk/payment` to this package (a later plan). Do not edit anything under
`packages/payment/`. You may read it.

## Global Constraints

- Work directly on `main`. No feature branches. Edit `src/`, never `dist/`.
- Commit after every task, **by path** (`git add <paths>` then `git commit`), never `git add -A` or `git add .`.
  Conventional Commits. Every commit message ends with this exact last line:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- No destructive git commands (`reset --hard`, `clean -fd`, `checkout .`, force push). The tree may hold unrelated
  local work: leave it alone.
- Package `packages/seal`, name `@nexload-sdk/seal`, version `0.0.0`, `"type": "module"`, `engines.node >=20.9.0`.
  Build, lint and tsconfig copied from `packages/payment`.
- `.` never imports `zod`, `payload`, `react` or `@payloadcms/ui`, and never contains `compactDecrypt` or
  `importPKCS8`. `./payload` and `./payload/client` never import the open path.
- Logging: this package is a pure library with no request, job, outbound-call or lifecycle boundary. Before writing
  any `catch` block, load the `logger` skill (`skills/logger/SKILL.md`) and walk its Decision flow; the expected
  outcome is **no log calls** (errors propagate to the caller, who logs once at its boundary). Therefore the package
  does **not** depend on `@nexload-sdk/logger`. Never use `console.*` in `src/`.
- Errors: `SealError` messages are fixed strings. Never put plaintext, tokens, PEM text or input values into an error
  message, `cause`, or error data. A `JSON.parse` failure after decryption throws **without** `cause` (a V8
  `SyntaxError` quotes the text it failed on).
- enola: the SessionStart hook pins the baseline. If `enola doctor` says no baseline is pinned, run
  `enola baseline pin` once, at Task 0. Never re-pin a baseline you did not pin in this session. Do not change the
  `--fail-on` policy.
- If an ESLint rule (perfectionist sorting, unicorn, stylistic) flags code written in this plan, fix it with
  `pnpm -C packages/seal exec eslint src --fix` and then by hand. Behavior must not change.

## Review Focus

1. **Header tampering** — a token whose protected header was rewritten to the opener's purpose must fail with
   `SEAL_INVALID` (the header is AEAD-authenticated), not open (Task 3).
2. **Plaintext leaks** — no error message, `cause`, stack or error data from any failure path contains the secret
   (Task 3, Task 5).
3. **Entry isolation** — `dist/index.js`, `dist/payload/index.js` and `dist/payload/client/index.js` contain no
   `compactDecrypt` / `importPKCS8` (Task 6).
4. **Forged sealed column** — a client-sent `sealedCredentials` or `hasCredentials` is always dropped by the hook
   (Task 5).
5. **Stale async seal in the browser** — a slow `seal()` resolving after a newer keystroke must not overwrite the
   newer value (Task 6).

---

## File structure

```
packages/seal/
  package.json  esbuild.config.mjs  eslint.config.mjs  tsconfig.json  README.md
  src/index.ts                               entry "."            createSealer, SealError, isSealError, codes, types
  src/core/errors.ts                         SealError, isSealError, sealErrorCodes, SealErrorCode
  src/core/pem.ts                            normalizePem, readPem
  src/core/format.ts                         SEAL_ALG, SEAL_ENC, readSealHeader, assertPurpose
  src/core/key-id.ts                         keyIdOf (RFC 7638 thumbprint of the X25519 public JWK)
  src/seal/sealer.ts                         createSealer
  src/open/index.ts                          entry "./open"       createOpener (+ SealError re-exports)
  src/open/opener.ts                         createOpener, private key import, decrypt
  src/open/cache.ts                          createTtlCache (also built alone for tests)
  src/payload/index.ts                       entry "./payload"    sealedCredentialsField
  src/payload/sealed-credentials-field.ts    fields + hooks
  src/payload/client/index.ts                entry "./payload/client" ("use client") SealedCredentialsField
  src/payload/client/sealed-credentials-field.tsx
  src/payload/client/helpers.ts              pure helpers (also built alone for tests)
  test/unit/fixtures.mjs                     key pairs, assertions, token surgery
  test/unit/seal.test.mjs
  test/unit/open.test.mjs
  test/unit/rotation.test.mjs
  test/unit/cache.test.mjs
  test/unit/no-plaintext.test.mjs
  test/unit/client-helpers.test.mjs
  test/unit/payload-field.test.mjs
  test/unit/entry-isolation.test.mjs
docs/packages/seal.md
skills/seal/SKILL.md  skills/seal/references/api.md  skills/seal/evals/evals.json  skills/seal/evals/trigger-evals.json
apps/docs/src/content/docs/packages/seal/{index,guides,api,optimization,agents}.mdx
apps/docs/examples/seal.ts
.changeset/seal-initial.md
```

---

## Task 0: Preflight

**Files:** none.

- [ ] **Step 1: Check the tree and branch.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git branch --show-current && git status --short
```

Expected: `main`. Note any pre-existing changes; never stage them.

- [ ] **Step 2: Check enola.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && enola doctor
```

If it reports no pinned baseline, run `enola baseline pin` once. Otherwise do nothing.

- [ ] **Step 3: Read before coding.** `AGENTS.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`,
  `docs/workflows/AGENT-GUIDELINES.md`, the spec, `skills/logger/SKILL.md` (Decision flow), and these payment files
  this package generalizes: `packages/payment/src/payload/collections/admin-components.ts`,
  `packages/payment/src/payload/client/credentials-field.tsx`, `packages/payment/src/payload/client/helpers.ts`,
  `packages/payment/src/payload/collections/methods.ts`, `packages/payment/src/core/errors.ts` (the
  `Symbol.hasInstance` pattern), `packages/payment/src/server/credentials-cache.ts`.

No commit.

---

## Task 1: Scaffold `packages/seal` and install `jose`

**Files:**
- Create: `packages/seal/package.json`, `packages/seal/esbuild.config.mjs`, `packages/seal/tsconfig.json`,
  `packages/seal/eslint.config.mjs`, `packages/seal/src/core/errors.ts`, `packages/seal/src/index.ts`,
  `packages/seal/test/unit/errors.test.mjs`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

- [ ] **Step 1: Create `packages/seal/package.json`.**

```json
{
  "name": "@nexload-sdk/seal",
  "version": "0.0.0",
  "private": false,
  "repository": {
    "type": "git",
    "url": "https://github.com/gecut/nexload-sdk.git",
    "directory": "packages/seal"
  },
  "license": "MIT",
  "type": "module",
  "description": "Seal JSON values to a project public key (JWE, X25519) so only the private-key holder can open them, with a Payload sealed-credentials field.",
  "keywords": [
    "seal",
    "jwe",
    "jose",
    "x25519",
    "credentials",
    "payload",
    "payload-cms",
    "nexload",
    "sdk"
  ],
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "default": "./dist/index.js"
    },
    "./open": {
      "types": "./dist/open/index.d.ts",
      "import": "./dist/open/index.js",
      "default": "./dist/open/index.js"
    },
    "./payload": {
      "types": "./dist/payload/index.d.ts",
      "import": "./dist/payload/index.js",
      "default": "./dist/payload/index.js"
    },
    "./payload/client": {
      "types": "./dist/payload/client/index.d.ts",
      "import": "./dist/payload/client/index.js",
      "default": "./dist/payload/client/index.js"
    },
    "./package.json": "./package.json"
  },
  "files": [
    "dist",
    "README.md",
    "package.json"
  ],
  "publishConfig": {
    "access": "public"
  },
  "engines": {
    "node": ">=20.9.0"
  },
  "scripts": {
    "build": "node esbuild.config.mjs",
    "lint": "eslint src",
    "test": "pnpm build && node --test test/unit/*.test.mjs"
  },
  "dependencies": {
    "jose": "^6.3.1"
  },
  "peerDependencies": {
    "@payloadcms/ui": ">=3.85.0 <4.0.0",
    "payload": ">=3.85.0 <4.0.0",
    "react": "^19.0.1 || ^19.1.2 || ^19.2.1",
    "zod": ">=4.2.0 <5.0.0"
  },
  "peerDependenciesMeta": {
    "@payloadcms/ui": {
      "optional": true
    },
    "payload": {
      "optional": true
    },
    "react": {
      "optional": true
    },
    "zod": {
      "optional": true
    }
  },
  "devDependencies": {
    "@nexload-sdk/bundler": "workspace:*",
    "@nexload-sdk/eslint-config": "workspace:*",
    "@nexload-sdk/typescript-config": "workspace:*",
    "@payloadcms/ui": "3.86.0",
    "@types/node": "catalog:",
    "@types/react": "^19.2.7",
    "eslint": "catalog:",
    "payload": "3.86.0",
    "react": "^19.2.3",
    "react-dom": "^19.2.3",
    "typescript": "catalog:",
    "zod": "4.4.3"
  }
}
```

(`jose` latest stable on npm was `6.3.1` when this plan was written. Run `pnpm view jose version`; if a newer 6.x
is out, use `^<that version>`. Do not move to a new major.)

- [ ] **Step 2: Create `packages/seal/esbuild.config.mjs`.** Entries grow task by task; the final list is given in
  Task 6. For now:

```js
import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
```

- [ ] **Step 3: Create `packages/seal/tsconfig.json`** (same as payment's).

```json
{
  "extends": "@nexload-sdk/typescript-config/node.json",
  "include": ["src/**/*.ts", "src/**/*.tsx"],
  "compilerOptions": {
    "outDir": "./dist",
    "declaration": true,
    "emitDeclarationOnly": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "jsxImportSource": "react"
  },
  "exclude": ["node_modules", "dist", "test"]
}
```

- [ ] **Step 4: Create `packages/seal/eslint.config.mjs`.**

```js
import { config } from "@nexload-sdk/eslint-config";

/** @type {import("eslint").Linter.Config} */
export default config;
```

- [ ] **Step 5: Install.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm install
```

Expected: exits 0; `packages/seal/node_modules/jose` exists; `pnpm-lock.yaml` changed.

- [ ] **Step 6: Verify the `jose` API this plan uses against the installed types.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk/packages/seal && grep -rn "export declare function importSPKI\|export declare function importPKCS8\|export declare function exportJWK\|export declare function calculateJwkThumbprint\|export declare function decodeProtectedHeader\|export declare function compactDecrypt\|export declare class CompactEncrypt" node_modules/jose/dist/types && grep -rn "extractable" node_modules/jose/dist/types/key/import.d.ts
```

Expected: one match for each of the seven names (`compactDecrypt` may show two overloads) and an `extractable`
option on the PEM import options. Then smoke-test X25519 `ECDH-ES` at runtime:

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk/packages/seal && node --input-type=module -e '
import { generateKeyPairSync } from "node:crypto";
import { CompactEncrypt, compactDecrypt, importSPKI, importPKCS8, exportJWK, calculateJwkThumbprint } from "jose";
const { publicKey, privateKey } = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const pub = await importSPKI(publicKey, "ECDH-ES", { extractable: true });
const priv = await importPKCS8(privateKey, "ECDH-ES", { extractable: true });
const pj = await exportJWK(pub); const sj = await exportJWK(priv);
const a = await calculateJwkThumbprint({ kty: pj.kty, crv: pj.crv, x: pj.x }, "sha256");
const b = await calculateJwkThumbprint({ kty: sj.kty, crv: sj.crv, x: sj.x }, "sha256");
const jwe = await new CompactEncrypt(new TextEncoder().encode("{\"ok\":true}")).setProtectedHeader({ alg: "ECDH-ES", enc: "A256GCM", kid: a, purpose: "t" }).encrypt(pub);
const { plaintext } = await compactDecrypt(jwe, priv, { keyManagementAlgorithms: ["ECDH-ES"], contentEncryptionAlgorithms: ["A256GCM"] });
process.stdout.write(String(a === b) + " " + jwe.split(".")[1].length + " " + new TextDecoder().decode(plaintext) + "\n");'
```

Expected output: `true 0 {"ok":true}` (thumbprints match, the encrypted-key part is empty for direct `ECDH-ES`,
plaintext round-trips). If any signature or behavior differs from this plan (for example the parameter type of
`calculateJwkThumbprint`), adapt the code in Tasks 2-3 to the installed types and say so in that task's commit
body.

- [ ] **Step 7: Write the failing test `packages/seal/test/unit/errors.test.mjs`.**

```js
import assert from "node:assert/strict";
import test from "node:test";

import { isSealError, SealError, sealErrorCodes } from "../../dist/index.js";

test("codes are the four documented codes", () => {
  assert.deepEqual([...sealErrorCodes].sort(), ["SEAL_INVALID", "SEAL_KEY_INVALID", "SEAL_KEY_UNKNOWN", "SEAL_PURPOSE_MISMATCH"]);
});

test("SealError carries code, name and a fixed message", () => {
  const error = new SealError("SEAL_KEY_UNKNOWN");
  assert.equal(error.name, "SealError");
  assert.equal(error.code, "SEAL_KEY_UNKNOWN");
  assert.equal(typeof error.message, "string");
  assert.ok(error instanceof Error);
  assert.ok(isSealError(error));
});

test("instanceof works on a duck-typed error from another bundle copy", () => {
  const foreign = Object.assign(new Error("x"), { name: "SealError", code: "SEAL_INVALID" });
  assert.ok(foreign instanceof SealError);
  assert.ok(isSealError(foreign));
  assert.ok(!(Object.assign(new Error("x"), { name: "SealError", code: "NOPE" }) instanceof SealError));
  assert.ok(!isSealError({ name: "SealError", code: "SEAL_INVALID" }));
});

test("cause is kept when given", () => {
  const cause = new Error("inner");
  assert.equal(new SealError("SEAL_INVALID", { cause }).cause, cause);
});
```

- [ ] **Step 8: Create `packages/seal/src/core/errors.ts`.**

```ts
export const sealErrorCodes = ["SEAL_INVALID", "SEAL_KEY_INVALID", "SEAL_KEY_UNKNOWN", "SEAL_PURPOSE_MISMATCH"] as const;

export type SealErrorCode = (typeof sealErrorCodes)[number];

/** Fixed texts: an error never carries plaintext, a token, key material or an input value. */
const MESSAGES: Record<SealErrorCode, string> = {
  SEAL_INVALID: "The sealed value is malformed, was tampered with, or does not hold a JSON value.",
  SEAL_KEY_INVALID: "A seal key is malformed, is not an X25519 key, is duplicated, or does not match its expected key id.",
  SEAL_KEY_UNKNOWN: "The sealed value names a key id this opener does not hold.",
  SEAL_PURPOSE_MISMATCH: "The sealed value was sealed for another purpose.",
};

/**
 * Duck type for a seal error: an `Error` named `SealError` whose `code` is a known code. Entry points
 * are bundled separately, so each holds its own SealError class; a plain prototype check would miss
 * an error thrown by another entry.
 */
function looksLikeSealError(value: unknown): boolean {
  if (!(value instanceof Error) || value.name !== "SealError") return false;

  const code = (value as { code?: unknown }).code;

  return typeof code === "string" && Object.hasOwn(MESSAGES, code);
}

export class SealError extends Error {
  /** `instanceof SealError` holds across entry points too (see `isSealError`). */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return looksLikeSealError(value);
  }

  readonly code: SealErrorCode;

  constructor(code: SealErrorCode, options?: { cause?: unknown }) {
    super(MESSAGES[code], options);
    this.name = "SealError";
    this.code = code;
  }
}

export function isSealError(value: unknown): value is SealError {
  return looksLikeSealError(value);
}
```

- [ ] **Step 9: Create `packages/seal/src/index.ts`** (grows in Task 2).

```ts
export { isSealError, SealError, type SealErrorCode, sealErrorCodes } from "./core/errors.js";
```

- [ ] **Step 10: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint
```

Expected: build prints `Build successful!`; `node --test` reports `pass 4`, `fail 0`; lint exits 0.

- [ ] **Step 11: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/package.json packages/seal/esbuild.config.mjs packages/seal/tsconfig.json packages/seal/eslint.config.mjs packages/seal/src packages/seal/test pnpm-lock.yaml && git commit -m "feat(seal): scaffold @nexload-sdk/seal with SealError

Package setup mirrors @nexload-sdk/payment (bundler, tsconfig, eslint,
node:test against dist). Adds jose and the SealError class with its
four codes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 2: `createSealer`

**Files:**
- Create: `packages/seal/src/core/pem.ts`, `packages/seal/src/core/format.ts`, `packages/seal/src/core/key-id.ts`,
  `packages/seal/src/seal/sealer.ts`, `packages/seal/test/unit/fixtures.mjs`, `packages/seal/test/unit/seal.test.mjs`
- Modify: `packages/seal/src/index.ts`

Behavior (from the spec): the factory is synchronous and validates eagerly (purpose; PEM shape after turning a
literal `\n` into a newline). Key import is lazy and memoized; a key that fails to import (or is not X25519) makes
every call reject with `SEAL_KEY_INVALID`. `kid` is the RFC 7638 SHA-256 JWK thumbprint of the public key. The
protected header is `{ alg: "ECDH-ES", enc: "A256GCM", kid, purpose }`. `seal` throws `SEAL_INVALID` for values
`JSON.stringify` cannot represent (returns `undefined` or throws). `isSealed(token)` is header-only: five parts,
empty encrypted-key part, `alg`, `enc`, this sealer's `kid` and `purpose`. Config shape errors (bad purpose) are
`TypeError`; key material errors are `SealError("SEAL_KEY_INVALID")`.

- [ ] **Step 1: Create the test fixtures `packages/seal/test/unit/fixtures.mjs`.**

```js
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

import { SealError } from "../../dist/index.js";

/** A fresh X25519 key pair as PEM: SPKI public, PKCS#8 private (what `openssl genpkey -algorithm X25519` gives). */
export function keyPair() {
  return generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

/** A P-256 key pair: valid PEM, valid for ECDH-ES, but not X25519. */
export function p256KeyPair() {
  return generateKeyPairSync("ec", {
    namedCurve: "P-256",
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

/** PEM written on one line with literal `\n`, as env files often hold it. */
export const escaped = (pem) => pem.replaceAll("\n", "\\n");

/** `assert.rejects` / `assert.throws` matcher for a SealError with `code`. */
export const sealCode = (code) => (error) => {
  assert.ok(error instanceof SealError, `expected SealError, got ${error?.name}`);
  assert.equal(error.code, code);
  return true;
};

export const decodeHeader = (token) => JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));

/** Replaces the protected header with `change(header)`, keeping the other four parts. */
export function rewriteHeader(token, change) {
  const [, ...rest] = token.split(".");
  return [Buffer.from(JSON.stringify(change(decodeHeader(token)))).toString("base64url"), ...rest].join(".");
}

/** Changes the first character of part `index`, which always changes the decoded bytes. */
export function flipPart(token, index) {
  const parts = token.split(".");
  const part = parts[index];
  parts[index] = (part[0] === "A" ? "B" : "A") + part.slice(1);
  return parts.join(".");
}

export const GARBAGE_PUBLIC_PEM = "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----";
export const GARBAGE_PRIVATE_PEM = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----";
```

- [ ] **Step 2: Write the failing test `packages/seal/test/unit/seal.test.mjs`.**

```js
import assert from "node:assert/strict";
import test from "node:test";

import { createSealer, SealError } from "../../dist/index.js";
import { decodeHeader, escaped, GARBAGE_PUBLIC_PEM, keyPair, p256KeyPair, sealCode } from "./fixtures.mjs";

const { publicKey, privateKey } = keyPair();
const PURPOSE = "nexload:test";

test("token is JWE compact with the documented protected header", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const token = await sealer.seal({ apiKey: "k" });
  const parts = token.split(".");
  assert.equal(parts.length, 5);
  assert.equal(parts[1], "", "ECDH-ES (direct) has an empty encrypted-key part");
  const header = decodeHeader(token);
  assert.equal(header.alg, "ECDH-ES");
  assert.equal(header.enc, "A256GCM");
  assert.equal(header.purpose, PURPOSE);
  assert.equal(header.kid, await sealer.keyId());
  assert.match(header.kid, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(header.epk.crv, "X25519");
});

test("sealing the same value twice gives different tokens", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  assert.notEqual(await sealer.seal("x"), await sealer.seal("x"));
});

test("values JSON cannot represent are SEAL_INVALID", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const circular = {};
  circular.self = circular;
  for (const value of [undefined, () => 1, Symbol("s"), 10n, circular]) {
    await assert.rejects(sealer.seal(value), sealCode("SEAL_INVALID"));
  }
});

test("isSealed accepts own tokens and rejects the rest", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const token = await sealer.seal({ a: 1 });
  assert.equal(await sealer.isSealed(token), true);
  const otherPurpose = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  assert.equal(await sealer.isSealed(otherPurpose), false);
  const otherKey = await createSealer({ publicKey: keyPair().publicKey, purpose: PURPOSE }).seal({ a: 1 });
  assert.equal(await sealer.isSealed(otherKey), false);
  for (const garbage of ["", "plain secret", "a.b.c", "a.b.c.d.e", token.slice(0, 20), undefined, null, 42, {}]) {
    assert.equal(await sealer.isSealed(garbage), false, `garbage ${String(garbage)}`);
  }
});

test("purpose must be a non-empty string of at most 128 characters", () => {
  for (const purpose of ["", "   ", undefined, 7, "x".repeat(129)]) {
    assert.throws(() => createSealer({ publicKey, purpose }), TypeError);
  }
});

test("malformed PEM is refused synchronously", () => {
  for (const bad of ["", "not a key", privateKey, undefined]) {
    assert.throws(() => createSealer({ publicKey: bad, purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  }
});

test("a well-shaped PEM that does not import rejects every call", async () => {
  const sealer = createSealer({ publicKey: GARBAGE_PUBLIC_PEM, purpose: PURPOSE });
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(sealer.keyId(), sealCode("SEAL_KEY_INVALID"));
});

test("a non-X25519 key is refused", async () => {
  const sealer = createSealer({ publicKey: p256KeyPair().publicKey, purpose: PURPOSE });
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
});

test("a PEM with literal \\n sequences works and gives the same kid", async () => {
  const plain = createSealer({ publicKey, purpose: PURPOSE });
  const oneLine = createSealer({ publicKey: escaped(publicKey), purpose: PURPOSE });
  assert.equal(await oneLine.keyId(), await plain.keyId());
  assert.equal(await plain.isSealed(await oneLine.seal({ ok: true })), true);
});

test("errors are SealError instances", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  await assert.rejects(sealer.seal(undefined), (error) => error instanceof SealError);
});
```

- [ ] **Step 3: Run it and confirm it fails.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test
```

Expected: FAIL, `createSealer` is not exported.

- [ ] **Step 4: Create `packages/seal/src/core/pem.ts`.**

```ts
import { SealError } from "./errors.js";

const PUBLIC_PEM = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/;
const PRIVATE_PEM = /^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PRIVATE KEY-----$/;

/** Turns literal `\n` sequences (one-line env values) and CRLF into newlines and trims. */
export function normalizePem(input: string): string {
  return input.replaceAll("\\n", "\n").replaceAll("\r\n", "\n").trim();
}

/**
 * The normalized PEM, or `SEAL_KEY_INVALID` when it is not an SPKI public key (`kind: "public"`) or
 * a PKCS#8 private key (`kind: "private"`). Shape only: whether it imports is checked on first use.
 */
export function readPem(input: unknown, kind: "private" | "public"): string {
  if (typeof input !== "string") throw new SealError("SEAL_KEY_INVALID");

  const pem = normalizePem(input);

  if (!(kind === "public" ? PUBLIC_PEM : PRIVATE_PEM).test(pem)) throw new SealError("SEAL_KEY_INVALID");

  return pem;
}
```

- [ ] **Step 5: Create `packages/seal/src/core/format.ts`.**

```ts
import { decodeProtectedHeader } from "jose";

export const SEAL_ALG = "ECDH-ES";
export const SEAL_ENC = "A256GCM";

const MAX_PURPOSE_LENGTH = 128;

export type SealHeader = { kid: string; purpose: string };

/**
 * The `kid` and `purpose` of a token shaped like one this package seals: JWE compact with five
 * parts, an empty encrypted-key part (direct `ECDH-ES`), `alg` `ECDH-ES`, `enc` `A256GCM` and string
 * `kid` and `purpose`. `undefined` for anything else. Reads the header only; it cannot tell whether
 * the token opens.
 */
export function readSealHeader(token: unknown): SealHeader | undefined {
  if (typeof token !== "string") return undefined;

  const parts = token.split(".");

  if (parts.length !== 5 || parts[1] !== "" || parts.some((part, index) => index !== 1 && part === "")) return undefined;

  let header: Record<string, unknown>;

  try {
    header = decodeProtectedHeader(token) as Record<string, unknown>;
  } catch {
    // Not a decodable header: the caller treats the token as not sealed.
    return undefined;
  }

  const { alg, enc, kid, purpose } = header;

  if (alg !== SEAL_ALG || enc !== SEAL_ENC || typeof kid !== "string" || typeof purpose !== "string") return undefined;

  return { kid, purpose };
}

/** The purpose, or a `TypeError` naming `owner` when it is not a non-empty string of at most 128 characters. */
export function assertPurpose(purpose: unknown, owner: string): string {
  if (typeof purpose !== "string" || purpose.trim() === "" || purpose.length > MAX_PURPOSE_LENGTH) {
    throw new TypeError(`${owner}: purpose must be a non-empty string of at most ${MAX_PURPOSE_LENGTH} characters`);
  }

  return purpose;
}
```

- [ ] **Step 6: Create `packages/seal/src/core/key-id.ts`.**

```ts
import { calculateJwkThumbprint, exportJWK } from "jose";

import { SealError } from "./errors.js";

/**
 * RFC 7638 SHA-256 thumbprint of the key's public X25519 JWK (`kty`, `crv`, `x`). Works for a public
 * key and for an extractable private key, which yields the same id. `SEAL_KEY_INVALID` for any other
 * key type.
 */
export async function keyIdOf(key: CryptoKey): Promise<string> {
  const { kty, crv, x } = await exportJWK(key);

  if (kty !== "OKP" || crv !== "X25519" || typeof x !== "string") throw new SealError("SEAL_KEY_INVALID");

  return calculateJwkThumbprint({ kty, crv, x }, "sha256");
}
```

- [ ] **Step 7: Create `packages/seal/src/seal/sealer.ts`.**

```ts
import { CompactEncrypt, importSPKI } from "jose";

import { SealError } from "../core/errors.js";
import { assertPurpose, readSealHeader, SEAL_ALG, SEAL_ENC } from "../core/format.js";
import { keyIdOf } from "../core/key-id.js";
import { readPem } from "../core/pem.js";

export type SealerOptions = {
  /** SPKI PEM of the project's X25519 public key. Literal `\n` sequences are read as newlines. */
  publicKey: string;
  /** Binds every token to one consumer, for example `nexload:sms`. */
  purpose: string;
};

export type Sealer = {
  readonly purpose: string;
  /** RFC 7638 thumbprint of the public key; the `kid` of every token this sealer makes. */
  keyId(): Promise<string>;
  /** Seals any JSON value into a JWE compact string. */
  seal(value: unknown): Promise<string>;
  /** Header-only check that `token` was sealed by this key for this purpose. Cannot tell whether it opens. */
  isSealed(token: unknown): Promise<boolean>;
};

type PublicKey = { key: CryptoKey; kid: string };

async function importPublicKey(pem: string): Promise<PublicKey> {
  try {
    // Public keys are exportable anyway; `extractable` makes that explicit for the thumbprint.
    const key = await importSPKI(pem, SEAL_ALG, { extractable: true });

    return { key, kid: await keyIdOf(key) };
  } catch (cause) {
    if (cause instanceof SealError) throw cause;
    throw new SealError("SEAL_KEY_INVALID", { cause });
  }
}

function toJson(value: unknown): string {
  let json: string | undefined;

  try {
    json = JSON.stringify(value);
  } catch {
    // No cause: the value is the caller's secret.
    throw new SealError("SEAL_INVALID");
  }

  if (json === undefined) throw new SealError("SEAL_INVALID");

  return json;
}

/**
 * Sealing side of the capability split: holds only the public key, so it can run in CMS and in the
 * browser. Key import happens on first use and is memoized; a key that fails to import makes every
 * call reject with `SEAL_KEY_INVALID`.
 */
export function createSealer(options: SealerOptions): Sealer {
  const purpose = assertPurpose(options.purpose, "createSealer");
  const pem = readPem(options.publicKey, "public");
  let imported: Promise<PublicKey> | undefined;
  const load = () => (imported ??= importPublicKey(pem));

  return {
    purpose,
    async keyId() {
      return (await load()).kid;
    },
    async seal(value) {
      const { key, kid } = await load();
      const plaintext = new TextEncoder().encode(toJson(value));

      return new CompactEncrypt(plaintext).setProtectedHeader({ alg: SEAL_ALG, enc: SEAL_ENC, kid, purpose }).encrypt(key);
    },
    async isSealed(token) {
      const header = readSealHeader(token);

      if (!header || header.purpose !== purpose) return false;

      return header.kid === (await load()).kid;
    },
  };
}
```

- [ ] **Step 8: Update `packages/seal/src/index.ts`.**

```ts
export { isSealError, SealError, type SealErrorCode, sealErrorCodes } from "./core/errors.js";
export { createSealer, type Sealer, type SealerOptions } from "./seal/sealer.js";
```

- [ ] **Step 9: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint
```

Expected: all tests pass (`fail 0`; 14 tests across `errors` and `seal`); lint exits 0.

- [ ] **Step 10: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/src packages/seal/test && git commit -m "feat(seal): add createSealer

JWE compact sealing with ECDH-ES + A256GCM on X25519 keys via jose. The
protected header carries the RFC 7638 kid and the purpose. isSealed is a
header-only check.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 3: `createOpener` with cache and rotation

**Files:**
- Create: `packages/seal/src/open/cache.ts`, `packages/seal/src/open/opener.ts`, `packages/seal/src/open/index.ts`,
  `packages/seal/test/unit/open.test.mjs`, `packages/seal/test/unit/rotation.test.mjs`,
  `packages/seal/test/unit/cache.test.mjs`, `packages/seal/test/unit/no-plaintext.test.mjs`
- Modify: `packages/seal/esbuild.config.mjs`

Behavior: `privateKeys` holds PKCS#8 PEM strings, or `{ pem, kid }` objects that pin the expected `kid` (a mismatch
is `SEAL_KEY_INVALID`). Synchronous checks: purpose (`TypeError`), non-empty `privateKeys` (`TypeError`),
`cacheTtlMs` finite and `>= 0` (`TypeError`, default 5 minutes), each PEM's shape and duplicate PEMs after
normalization (`SEAL_KEY_INVALID`). Lazy, memoized: import each key, derive its `kid`, reject duplicates by `kid`;
any failure makes every call reject with `SEAL_KEY_INVALID`. Keys used for decryption are re-imported as
non-extractable. `open(token)` order: header shape → `SEAL_INVALID`; header purpose ≠ opener purpose →
`SEAL_PURPOSE_MISMATCH`; keys load; unknown `kid` → `SEAL_KEY_UNKNOWN`; cache hit → parse cached JSON; decrypt
failure → `SEAL_INVALID` (with the `jose` error as `cause`); invalid UTF-8 or JSON → `SEAL_INVALID` without
`cause`. The cache is keyed by token, holds the decrypted JSON text in memory only, returns a fresh parsed value
per call, and prunes expired entries on access; `cacheTtlMs: 0` disables it.

- [ ] **Step 1: Add the two new entries to `packages/seal/esbuild.config.mjs`.**

```js
const entries = [
  "src/index.ts",
  "src/open/index.ts",
  // Built on its own so unit tests can drive it with a fake clock.
  "src/open/cache.ts",
];
```

- [ ] **Step 2: Write the failing tests.**

`packages/seal/test/unit/open.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { createSealer, SealError } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { escaped, flipPart, keyPair, rewriteHeader, sealCode } from "./fixtures.mjs";

const { publicKey, privateKey } = keyPair();
const PURPOSE = "nexload:test";
const sealer = createSealer({ publicKey, purpose: PURPOSE });
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });

test("round trip for objects, arrays, strings, numbers, booleans, null and Persian text", async () => {
  const values = [
    { apiKey: "k-123", nested: { list: [1, 2, 3], flag: false } },
    [1, "two", null, { three: 3 }],
    "plain string",
    42,
    -0.5,
    true,
    null,
    { merchant: "فروشگاه نمونه", note: "سلام، این یک متن فارسی است ۱۲۳" },
  ];
  for (const value of values) {
    assert.deepEqual(await opener.open(await sealer.seal(value)), value);
  }
});

test("keyIds lists the derived kid", async () => {
  assert.deepEqual(await opener.keyIds(), [await sealer.keyId()]);
});

test("wrong purpose is SEAL_PURPOSE_MISMATCH", async () => {
  const token = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  await assert.rejects(opener.open(token), sealCode("SEAL_PURPOSE_MISMATCH"));
});

test("a header rewritten to the opener's purpose fails authentication", async () => {
  const token = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  const forged = rewriteHeader(token, (header) => ({ ...header, purpose: PURPOSE }));
  await assert.rejects(opener.open(forged), sealCode("SEAL_INVALID"));
});

test("any other header change fails authentication", async () => {
  const token = await sealer.seal({ a: 1 });
  await assert.rejects(opener.open(rewriteHeader(token, (header) => ({ ...header, extra: 1 }))), sealCode("SEAL_INVALID"));
});

test("tampered iv, ciphertext or tag is SEAL_INVALID", async () => {
  const token = await sealer.seal({ secret: "value" });
  for (const index of [2, 3, 4]) {
    await assert.rejects(opener.open(flipPart(token, index)), sealCode("SEAL_INVALID"));
  }
});

test("truncated tokens and garbage are SEAL_INVALID", async () => {
  const token = await sealer.seal({ a: 1 });
  const cases = [token.slice(0, -4), token.split(".").slice(0, 4).join("."), "", "garbage", "a.b.c.d.e", 42, undefined, null];
  for (const bad of cases) {
    await assert.rejects(opener.open(bad), sealCode("SEAL_INVALID"), `case ${String(bad).slice(0, 20)}`);
  }
});

test("errors from the open entry are instances of the root SealError", async () => {
  await assert.rejects(opener.open("garbage"), (error) => error instanceof SealError);
});

test("\\n-escaped private PEM opens", async () => {
  const oneLine = createOpener({ privateKeys: [escaped(privateKey)], purpose: PURPOSE });
  assert.deepEqual(await oneLine.open(await sealer.seal("ok")), "ok");
});

test("config shape errors are TypeError", () => {
  assert.throws(() => createOpener({ privateKeys: [], purpose: PURPOSE }), TypeError);
  assert.throws(() => createOpener({ privateKeys: undefined, purpose: PURPOSE }), TypeError);
  assert.throws(() => createOpener({ privateKeys: [privateKey], purpose: "" }), TypeError);
  for (const cacheTtlMs of [-1, Number.NaN, Number.POSITIVE_INFINITY, "60"]) {
    assert.throws(() => createOpener({ privateKeys: [privateKey], purpose: PURPOSE, cacheTtlMs }), TypeError);
  }
});
```

`packages/seal/test/unit/rotation.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { escaped, GARBAGE_PRIVATE_PEM, keyPair, p256KeyPair, sealCode } from "./fixtures.mjs";

const PURPOSE = "nexload:test";
const oldKeys = keyPair();
const newKeys = keyPair();
const oldSealer = createSealer({ publicKey: oldKeys.publicKey, purpose: PURPOSE });
const newSealer = createSealer({ publicKey: newKeys.publicKey, purpose: PURPOSE });

test("a token sealed with the old key opens while both keys are configured", async () => {
  const opener = createOpener({ privateKeys: [newKeys.privateKey, oldKeys.privateKey], purpose: PURPOSE });
  assert.deepEqual(await opener.open(await oldSealer.seal({ v: "old" })), { v: "old" });
  assert.deepEqual(await opener.open(await newSealer.seal({ v: "new" })), { v: "new" });
  assert.deepEqual(await opener.keyIds(), [await newSealer.keyId(), await oldSealer.keyId()]);
});

test("unknown kid is SEAL_KEY_UNKNOWN", async () => {
  const opener = createOpener({ privateKeys: [newKeys.privateKey], purpose: PURPOSE });
  await assert.rejects(opener.open(await oldSealer.seal({ v: "old" })), sealCode("SEAL_KEY_UNKNOWN"));
});

test("a pinned kid that matches its key works", async () => {
  const opener = createOpener({ privateKeys: [{ pem: newKeys.privateKey, kid: await newSealer.keyId() }], purpose: PURPOSE });
  assert.equal(await opener.open(await newSealer.seal("x")), "x");
});

test("a private key that does not match its pinned kid rejects every call", async () => {
  const opener = createOpener({ privateKeys: [{ pem: newKeys.privateKey, kid: await oldSealer.keyId() }], purpose: PURPOSE });
  await assert.rejects(opener.open(await newSealer.seal("x")), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(opener.keyIds(), sealCode("SEAL_KEY_INVALID"));
});

test("duplicate keys are refused synchronously, also when one is \\n-escaped", () => {
  assert.throws(() => createOpener({ privateKeys: [newKeys.privateKey, newKeys.privateKey], purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  assert.throws(
    () => createOpener({ privateKeys: [newKeys.privateKey, escaped(newKeys.privateKey)], purpose: PURPOSE }),
    sealCode("SEAL_KEY_INVALID"),
  );
});

test("malformed PEM is refused synchronously", () => {
  for (const bad of ["", "nope", newKeys.publicKey, 5, { pem: "nope", kid: "x" }, { pem: newKeys.privateKey }]) {
    assert.throws(() => createOpener({ privateKeys: [bad], purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  }
});

test("a well-shaped PEM that does not import rejects every call", async () => {
  const opener = createOpener({ privateKeys: [GARBAGE_PRIVATE_PEM], purpose: PURPOSE });
  const token = await newSealer.seal("x");
  await assert.rejects(opener.open(token), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(opener.open(token), sealCode("SEAL_KEY_INVALID"));
});

test("a non-X25519 private key is refused", async () => {
  const opener = createOpener({ privateKeys: [p256KeyPair().privateKey], purpose: PURPOSE });
  await assert.rejects(opener.keyIds(), sealCode("SEAL_KEY_INVALID"));
});
```

`packages/seal/test/unit/cache.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { createSealer } from "../../dist/index.js";
import { createTtlCache } from "../../dist/open/cache.js";
import { createOpener } from "../../dist/open/index.js";
import { keyPair } from "./fixtures.mjs";

test("hit within the TTL, miss after it, expired entries pruned", () => {
  let now = 1_000;
  const cache = createTtlCache(500, () => now);
  cache.set("t1", "v1");
  now += 499;
  assert.equal(cache.get("t1"), "v1");
  now += 1;
  assert.equal(cache.get("t1"), undefined);
  assert.equal(cache.size, 0);
});

test("pruning on access drops other expired entries too", () => {
  let now = 0;
  const cache = createTtlCache(100, () => now);
  cache.set("a", "1");
  now = 50;
  cache.set("b", "2");
  now = 120;
  assert.equal(cache.get("b"), "2");
  assert.equal(cache.size, 1);
});

test("ttl 0 stores nothing", () => {
  const cache = createTtlCache(0);
  cache.set("t", "v");
  assert.equal(cache.get("t"), undefined);
  assert.equal(cache.size, 0);
});

test("opener with cacheTtlMs 0 opens the same token repeatedly", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal({ a: 1 });
  const opener = createOpener({ privateKeys: [privateKey], purpose: "p", cacheTtlMs: 0 });
  assert.deepEqual(await opener.open(token), { a: 1 });
  assert.deepEqual(await opener.open(token), { a: 1 });
});

test("cached opens return a fresh value each time", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal({ list: [1] });
  const opener = createOpener({ privateKeys: [privateKey], purpose: "p" });
  const first = await opener.open(token);
  first.list.push(2);
  assert.deepEqual(await opener.open(token), { list: [1] });
});

test("a cached token still checks purpose", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal(1);
  await createOpener({ privateKeys: [privateKey], purpose: "p" }).open(token);
  await assert.rejects(createOpener({ privateKeys: [privateKey], purpose: "q" }).open(token), { code: "SEAL_PURPOSE_MISMATCH" });
});
```

`packages/seal/test/unit/no-plaintext.test.mjs`:

```js
import assert from "node:assert/strict";
import test from "node:test";

import { CompactEncrypt, importSPKI } from "jose";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { flipPart, keyPair, rewriteHeader } from "./fixtures.mjs";

const SECRET = "S3cr3t-ﺱﺭ-value-9f2c";
const PURPOSE = "nexload:test";
const { publicKey, privateKey } = keyPair();
const sealer = createSealer({ publicKey, purpose: PURPOSE });
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });

/** Every string reachable from an error: message, stack, own props, cause chain. */
function texts(error, seen = new Set()) {
  if (error === null || error === undefined || seen.has(error)) return [];
  if (typeof error !== "object") return [String(error)];
  seen.add(error);
  const out = [String(error.message), String(error.stack), String(error)];
  for (const key of Object.getOwnPropertyNames(error)) {
    const value = error[key];
    out.push(...(typeof value === "object" ? texts(value, seen) : [String(value)]));
  }
  return out;
}

async function capture(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a rejection");
}

/** A token with this package's header but an arbitrary plaintext. */
async function rawToken(bytes) {
  const key = await importSPKI(publicKey, "ECDH-ES");
  return new CompactEncrypt(bytes).setProtectedHeader({ alg: "ECDH-ES", enc: "A256GCM", kid: await sealer.keyId(), purpose: PURPOSE }).encrypt(key);
}

test("no failure path leaks the plaintext", async () => {
  const token = await sealer.seal({ apiKey: SECRET });
  const circular = { apiKey: SECRET };
  circular.self = circular;
  const errors = [
    await capture(opener.open(flipPart(token, 3))),
    await capture(opener.open(flipPart(token, 4))),
    await capture(opener.open(rewriteHeader(token, (h) => ({ ...h, extra: 1 })))),
    await capture(createOpener({ privateKeys: [privateKey], purpose: "nexload:other" }).open(token)),
    await capture(createOpener({ privateKeys: [keyPair().privateKey], purpose: PURPOSE }).open(token)),
    await capture(opener.open(await rawToken(new TextEncoder().encode(`not json ${SECRET}`)))),
    await capture(opener.open(await rawToken(new Uint8Array([0xff, 0xfe, ...new TextEncoder().encode(SECRET)])))),
    await capture(sealer.seal(circular)),
    await capture(sealer.seal(10n)),
  ];
  for (const error of errors) {
    assert.equal(error.name, "SealError");
    for (const text of texts(error)) assert.ok(!text.includes(SECRET), `leak in ${error.code}: ${text.slice(0, 80)}`);
  }
});

test("a JSON parse failure has no cause", async () => {
  const error = await capture(opener.open(await rawToken(new TextEncoder().encode(`{${SECRET}`))));
  assert.equal(error.code, "SEAL_INVALID");
  assert.equal(error.cause, undefined);
});
```

- [ ] **Step 3: Run and confirm failure.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test
```

Expected: FAIL, `dist/open/index.js` missing.

- [ ] **Step 4: Create `packages/seal/src/open/cache.ts`.**

```ts
export type TtlCache = {
  get(token: string): string | undefined;
  set(token: string, json: string): void;
  readonly size: number;
};

/**
 * In-memory map from token to its decrypted JSON text, each entry living `ttlMs`. A re-sealed value
 * is a new token, so a stale entry is never served for new credentials; it ages out. Expired entries
 * are pruned on every `get`. `ttlMs` 0 stores nothing. Plaintext lives only here and is never logged.
 */
export function createTtlCache(ttlMs: number, now: () => number = Date.now): TtlCache {
  const entries = new Map<string, { json: string; expiresAt: number }>();

  const prune = (at: number) => {
    for (const [token, entry] of entries) if (entry.expiresAt <= at) entries.delete(token);
  };

  return {
    get(token) {
      if (ttlMs === 0) return undefined;
      prune(now());

      return entries.get(token)?.json;
    },
    set(token, json) {
      if (ttlMs === 0) return;
      entries.set(token, { json, expiresAt: now() + ttlMs });
    },
    get size() {
      return entries.size;
    },
  };
}
```

- [ ] **Step 5: Create `packages/seal/src/open/opener.ts`.**

```ts
import { compactDecrypt, importPKCS8 } from "jose";

import { SealError } from "../core/errors.js";
import { assertPurpose, readSealHeader, SEAL_ALG, SEAL_ENC } from "../core/format.js";
import { keyIdOf } from "../core/key-id.js";
import { readPem } from "../core/pem.js";
import { createTtlCache } from "./cache.js";

/** A PKCS#8 PEM private key, or one pinned to its expected `kid` (RFC 7638 thumbprint). */
export type PrivateKeyInput = string | { pem: string; kid: string };

export type OpenerOptions = {
  /** Current key first; older keys stay until nothing sealed with them is left. */
  privateKeys: readonly PrivateKeyInput[];
  /** Must equal the sealer's purpose. */
  purpose: string;
  /** How long opened values stay in memory, keyed by token. Default 5 minutes; 0 disables the cache. */
  cacheTtlMs?: number;
};

export type Opener = {
  readonly purpose: string;
  /** The `kid` of every configured key, in `privateKeys` order. */
  keyIds(): Promise<string[]>;
  /** Opens a token sealed for this purpose. The value is unvalidated JSON; parse it with your schema. */
  open(token: unknown): Promise<unknown>;
};

const DEFAULT_CACHE_TTL_MS = 5 * 60_000;

type KeyInput = { pem: string; kid?: string };

function readKeyInput(input: unknown): KeyInput {
  if (typeof input === "string") return { pem: readPem(input, "private") };
  if (typeof input === "object" && input !== null) {
    const { pem, kid } = input as { pem?: unknown; kid?: unknown };

    if (typeof kid !== "string" || kid === "") throw new SealError("SEAL_KEY_INVALID");

    return { pem: readPem(pem, "private"), kid };
  }

  throw new SealError("SEAL_KEY_INVALID");
}

async function importOne(input: KeyInput): Promise<{ kid: string; key: CryptoKey }> {
  try {
    // Extractable only long enough to derive the kid; decryption uses a non-extractable copy.
    const kid = await keyIdOf(await importPKCS8(input.pem, SEAL_ALG, { extractable: true }));

    if (input.kid !== undefined && input.kid !== kid) throw new SealError("SEAL_KEY_INVALID");

    return { kid, key: await importPKCS8(input.pem, SEAL_ALG) };
  } catch (cause) {
    if (cause instanceof SealError) throw cause;
    throw new SealError("SEAL_KEY_INVALID", { cause });
  }
}

async function importKeys(inputs: readonly KeyInput[]): Promise<Map<string, CryptoKey>> {
  const imported = await Promise.all(inputs.map((input) => importOne(input)));
  const keys = new Map<string, CryptoKey>();

  for (const { kid, key } of imported) {
    if (keys.has(kid)) throw new SealError("SEAL_KEY_INVALID");
    keys.set(kid, key);
  }

  return keys;
}

async function decrypt(token: string, key: CryptoKey): Promise<string> {
  let plaintext: Uint8Array;

  try {
    ({ plaintext } = await compactDecrypt(token, key, { keyManagementAlgorithms: [SEAL_ALG], contentEncryptionAlgorithms: [SEAL_ENC] }));
  } catch (cause) {
    throw new SealError("SEAL_INVALID", { cause });
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    // No cause: the bytes are the secret.
    throw new SealError("SEAL_INVALID");
  }
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    // No cause: a V8 SyntaxError quotes the decrypted text.
    throw new SealError("SEAL_INVALID");
  }
}

/**
 * Opening side of the capability split (API only). Picks the key by the token's `kid`, refuses a
 * token sealed for another purpose before decrypting, and caches opened values in memory.
 */
export function createOpener(options: OpenerOptions): Opener {
  const purpose = assertPurpose(options.purpose, "createOpener");

  if (!Array.isArray(options.privateKeys) || options.privateKeys.length === 0) {
    throw new TypeError("createOpener: privateKeys must hold at least one PKCS#8 PEM private key");
  }

  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  if (typeof cacheTtlMs !== "number" || !Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
    throw new TypeError("createOpener: cacheTtlMs must be a finite number >= 0");
  }

  const inputs = options.privateKeys.map((input) => readKeyInput(input));

  if (new Set(inputs.map((input) => input.pem)).size !== inputs.length) throw new SealError("SEAL_KEY_INVALID");

  const cache = createTtlCache(cacheTtlMs);
  let loaded: Promise<Map<string, CryptoKey>> | undefined;
  const load = () => (loaded ??= importKeys(inputs));

  return {
    purpose,
    async keyIds() {
      return [...(await load()).keys()];
    },
    async open(token) {
      const header = readSealHeader(token);

      if (!header) throw new SealError("SEAL_INVALID");
      if (header.purpose !== purpose) throw new SealError("SEAL_PURPOSE_MISMATCH");

      const key = (await load()).get(header.kid);

      if (!key) throw new SealError("SEAL_KEY_UNKNOWN");

      const text = token as string;
      const cached = cache.get(text);

      if (cached !== undefined) return parseJson(cached);

      const json = await decrypt(text, key);
      const value = parseJson(json);

      cache.set(text, json);

      return value;
    },
  };
}
```

- [ ] **Step 6: Create `packages/seal/src/open/index.ts`.**

```ts
export { isSealError, SealError, type SealErrorCode, sealErrorCodes } from "../core/errors.js";
export { createOpener, type Opener, type OpenerOptions, type PrivateKeyInput } from "./opener.js";
```

- [ ] **Step 7: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint
```

Expected: every test passes (`fail 0`); lint exits 0. If the `fatal` `TextDecoder` or `compactDecrypt` option names
differ in the installed `jose`/TS lib, fix types only; keep behavior.

- [ ] **Step 8: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/esbuild.config.mjs packages/seal/src packages/seal/test && git commit -m "feat(seal): add createOpener with key rotation and cache

./open picks the private key by kid, refuses other purposes before
decrypting, accepts several keys for rotation and caches opened JSON in
memory per token. Errors never carry plaintext.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Admin helpers (`./payload/client/helpers.ts`)

Generalizes the credential part of `packages/payment/src/payload/client/helpers.ts` (`credentialInputs`,
`readInputValue`, `sealCredentialInputs`, `groupIssues`, `hasStoredCredentials`, `credentialsState`,
`INVALID_CREDENTIALS_INPUT`). Differences: sealing is async (WebCrypto), so validation (`checkCredentialInputs`, sync)
is split from sealing (`sealCredentialInputs`, async); the sealed result field is `token`; field names are
parameters. Payment's refund/admin-action helpers are not ported.

**Files:**
- Create: `packages/seal/src/payload/client/helpers.ts`, `packages/seal/test/unit/client-helpers.test.mjs`
- Modify: `packages/seal/esbuild.config.mjs`

- [ ] **Step 1: Add the entry** `"src/payload/client/helpers.ts"` to `esbuild.config.mjs` with the comment
  `// Pure helpers of the admin component, built on their own so unit tests can import them.`

- [ ] **Step 2: Write the failing test `packages/seal/test/unit/client-helpers.test.mjs`.**

```js
import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import {
  checkCredentialInputs,
  credentialInputs,
  credentialsState,
  groupIssues,
  hasStoredCredentials,
  INVALID_CREDENTIALS_INPUT,
  readInputValue,
  sealCredentialInputs,
} from "../../dist/payload/client/helpers.js";
import { keyPair } from "./fixtures.mjs";

const schema = z.toJSONSchema(
  z.object({ apiKey: z.string().min(10), retries: z.number().int().optional(), sandbox: z.boolean().optional(), region: z.enum(["ir", "eu"]).optional() }),
  { io: "input" },
);

test("credentialInputs maps JSON Schema types to input kinds, in order", () => {
  assert.deepEqual(credentialInputs(schema), [
    { name: "apiKey", required: true, kind: "secret" },
    { name: "retries", required: false, kind: "number" },
    { name: "sandbox", required: false, kind: "boolean" },
    { name: "region", required: false, kind: "enum", options: ["ir", "eu"] },
  ]);
});

test("readInputValue types the raw input", () => {
  assert.equal(readInputValue("boolean", true), true);
  assert.equal(readInputValue("secret", ""), undefined);
  assert.equal(readInputValue("secret", "  a "), "  a ");
  assert.equal(readInputValue("number", "12"), 12);
  assert.equal(readInputValue("number", "x1"), "x1");
});

test("checkCredentialInputs: empty, invalid with paths, valid with parsed data", () => {
  assert.deepEqual(checkCredentialInputs({}, schema), { status: "empty" });
  assert.deepEqual(checkCredentialInputs({ apiKey: undefined }, schema), { status: "empty" });
  const invalid = checkCredentialInputs({ apiKey: "short" }, schema);
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.issues[0].path, "apiKey");
  assert.deepEqual(checkCredentialInputs({ apiKey: "0123456789", unknown: "x" }, schema), { status: "valid", data: { apiKey: "0123456789" } });
});

test("sealCredentialInputs seals only valid input, and the token opens to the parsed data", async () => {
  const { publicKey, privateKey } = keyPair();
  const sealer = createSealer({ publicKey, purpose: "nexload:test" });
  assert.deepEqual(await sealCredentialInputs({}, schema, sealer), { status: "empty" });
  assert.equal((await sealCredentialInputs({ apiKey: "x" }, schema, sealer)).status, "invalid");
  const sealed = await sealCredentialInputs({ apiKey: "0123456789", sandbox: true }, schema, sealer);
  assert.equal(sealed.status, "sealed");
  const opener = createOpener({ privateKeys: [privateKey], purpose: "nexload:test" });
  assert.deepEqual(await opener.open(sealed.token), { apiKey: "0123456789", sandbox: true });
});

test("groupIssues splits by first path segment", () => {
  const { byName, other } = groupIssues([{ path: "apiKey", message: "a" }, { path: "", message: "b" }, { path: "zzz.y", message: "c" }], ["apiKey"]);
  assert.deepEqual(byName.get("apiKey"), [{ path: "apiKey", message: "a" }]);
  assert.deepEqual(other.map((issue) => issue.message), ["b", "c"]);
});

test("hasStoredCredentials reads the configured field names", () => {
  const names = { discriminatorField: "provider", flagField: "hasCredentials" };
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: true }, names, "kavenegar"), true);
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: true }, names, "other"), false);
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: false }, names, "kavenegar"), false);
  assert.equal(hasStoredCredentials(undefined, names, "kavenegar"), false);
});

test("credentialsState and the invalid marker", () => {
  assert.equal(credentialsState({ hasCredentials: true, replacing: false }), "set");
  assert.equal(credentialsState({ hasCredentials: true, replacing: true }), "editing");
  assert.equal(credentialsState({ hasCredentials: false, replacing: false }), "editing");
  assert.equal(INVALID_CREDENTIALS_INPUT, "invalid");
});
```

- [ ] **Step 3: Run and confirm failure** (`pnpm -C packages/seal test` → helpers module missing).

- [ ] **Step 4: Create `packages/seal/src/payload/client/helpers.ts`.**

```ts
/**
 * Pure logic behind `SealedCredentialsField`: no React, no Payload runtime. Safe in the browser.
 */
import { z } from "zod";

import type { Sealer } from "../../seal/sealer.js";

/**
 * A credentials schema as JSON Schema (`z.toJSONSchema(schema, { io: "input" })`), built by
 * `sealedCredentialsField`. zod schemas cannot cross to the client; this can.
 */
export type CredentialsJsonSchema = {
  type?: unknown;
  properties?: Record<string, CredentialPropertySchema>;
  required?: string[];
  [key: string]: unknown;
};

type CredentialPropertySchema = { type?: unknown; enum?: unknown[]; [key: string]: unknown };

/** How `SealedCredentialsField` renders one credential key, from its JSON Schema type. */
export type CredentialInputKind = "boolean" | "enum" | "number" | "secret";

export type CredentialInputField = { name: string; required: boolean; kind: CredentialInputKind; options?: string[] };

/** One schema issue, with the credential key it belongs to (`""` for the whole object). */
export type CredentialIssue = { path: string; message: string };

export type CheckedInput =
  | { status: "empty" }
  | { status: "invalid"; issues: CredentialIssue[] }
  | { status: "valid"; data: unknown };

export type SealedInput =
  | { status: "empty" }
  | { status: "invalid"; issues: CredentialIssue[] }
  | { status: "sealed"; token: string };

/** Sibling field names the component reads from the saved document. */
export type CredentialsFieldNames = { discriminatorField: string; flagField: string };

function inputKind(property: CredentialPropertySchema): Pick<CredentialInputField, "kind" | "options"> {
  if (Array.isArray(property.enum) && property.enum.every((option) => typeof option === "string")) {
    return { kind: "enum", options: property.enum as string[] };
  }
  if (property.type === "boolean") return { kind: "boolean" };
  if (property.type === "number" || property.type === "integer") return { kind: "number" };

  return { kind: "secret" };
}

/** The inputs to render: one per top-level schema property, in schema order. */
export function credentialInputs(schema: CredentialsJsonSchema): CredentialInputField[] {
  const required = new Set(schema.required ?? []);

  return Object.entries(schema.properties ?? {}).map(([name, property]) => ({ name, required: required.has(name), ...inputKind(property) }));
}

/**
 * The value an input holds, typed for its kind. Only `""` is blank (returned as `undefined`); text
 * is never trimmed. A number input with text that is not a number keeps the text, so the schema
 * reports it.
 */
export function readInputValue(kind: CredentialInputKind, raw: boolean | string): unknown {
  if (kind === "boolean") return raw === true;
  if (raw === "") return undefined;
  if (kind === "number" && typeof raw === "string") {
    const parsed = Number(raw);

    return Number.isNaN(parsed) ? raw : parsed;
  }

  return raw;
}

const rebuilt = new WeakMap<CredentialsJsonSchema, z.ZodType>();

function zodSchemaOf(schema: CredentialsJsonSchema): z.ZodType {
  let built = rebuilt.get(schema);

  if (!built) {
    built = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
    rebuilt.set(schema, built);
  }

  return built;
}

/**
 * Checks the typed credentials against the full schema (rebuilt from its JSON Schema). Only the
 * schema's keys are kept and `undefined` values (blank inputs, untouched checkboxes) are dropped.
 * Nothing typed is `empty` (keep the stored credentials); a schema failure is `invalid` with each
 * issue's key; otherwise `valid` with exactly what the schema returns.
 */
export function checkCredentialInputs(values: Record<string, unknown>, schema: CredentialsJsonSchema): CheckedInput {
  const filled: Record<string, unknown> = {};

  for (const input of credentialInputs(schema)) {
    const value = values[input.name];

    if (value !== undefined) filled[input.name] = value;
  }

  if (Object.keys(filled).length === 0) return { status: "empty" };

  const parsed = zodSchemaOf(schema).safeParse(filled);

  if (!parsed.success) {
    return { status: "invalid", issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })) };
  }

  return { status: "valid", data: parsed.data };
}

/** `checkCredentialInputs`, then seals a valid result. The result never carries the plaintext. */
export async function sealCredentialInputs(
  values: Record<string, unknown>,
  schema: CredentialsJsonSchema,
  sealer: Pick<Sealer, "seal">,
): Promise<SealedInput> {
  const checked = checkCredentialInputs(values, schema);

  if (checked.status !== "valid") return checked;

  return { status: "sealed", token: await sealer.seal(checked.data) };
}

/** Issues grouped by the input they belong to (first path segment); the rest go to `other`. */
export function groupIssues(issues: readonly CredentialIssue[], names: readonly string[]): { byName: Map<string, CredentialIssue[]>; other: CredentialIssue[] } {
  const known = new Set(names);
  const byName = new Map<string, CredentialIssue[]>();
  const other: CredentialIssue[] = [];

  for (const issue of issues) {
    const [name = ""] = issue.path.split(".");

    if (known.has(name)) byName.set(name, [...(byName.get(name) ?? []), issue]);
    else other.push(issue);
  }

  return { byName, other };
}

/**
 * Whether the saved document holds credentials for the discriminator value now selected in the form.
 * Read from the saved document, so a save (also one that changed the discriminator) shows at once;
 * credentials sealed for another value are cleared on save, so they do not count.
 */
export function hasStoredCredentials(saved: Record<string, unknown> | undefined, names: CredentialsFieldNames, formDiscriminator: unknown): boolean {
  return saved?.[names.flagField] === true && saved[names.discriminatorField] === formDiscriminator;
}

/** `set` shows "Set" with a Replace button; `editing` shows the inputs. */
export function credentialsState({ hasCredentials, replacing }: { hasCredentials: boolean; replacing: boolean }): "editing" | "set" {
  return hasCredentials && !replacing ? "set" : "editing";
}

/**
 * Value the component submits while the typed credentials fail the schema or are still being sealed.
 * It is not a token, so the field's validation shows an error and CMS refuses to save it.
 */
export const INVALID_CREDENTIALS_INPUT = "invalid";
```

- [ ] **Step 5: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint
```

Expected: all tests pass, lint exits 0.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/esbuild.config.mjs packages/seal/src packages/seal/test && git commit -m "feat(seal): add admin credential helpers

Generalized from @nexload-sdk/payment's credentials helpers: schema-driven
inputs, sync validation split from async browser sealing, and
configurable discriminator and flag field names.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 5: `sealedCredentialsField` (`./payload`)

Generalizes `credentialsFieldComponent` (`admin-components.ts`), the `credentialsInput` / `sealedCredentials` /
`hasCredentials` fields, `sealCredentialsHook` and `stripSealedCredentials` (`methods.ts`) from payment.

Options (defaults in brackets): `publicKey`, `purpose`, `schemas` (record of zod object schemas, at least one),
`discriminatorField` [`"type"`], `inputField` [`"credentialsInput"`], `sealedField` [`"sealedCredentials"`],
`flagField` [`"hasCredentials"`], `label` [`"Credentials"`], `description`, `rejectInput` [Payload `APIError`,
status 400]. Returns `{ fields, hooks: { beforeChange, afterRead }, sealer }`. Fields must sit at the document's top
level (the hooks read `data[name]`). Input/flag fields show only when the discriminator value has a schema.

**Files:**
- Create: `packages/seal/src/payload/sealed-credentials-field.ts`, `packages/seal/src/payload/index.ts`,
  `packages/seal/test/unit/payload-field.test.mjs`
- Modify: `packages/seal/esbuild.config.mjs`

- [ ] **Step 1: Verify the Payload `APIError` signature.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && grep -n "constructor" packages/seal/node_modules/payload/dist/errors/APIError.d.ts
```

Expected: `constructor(message: string, status?: number, data?: TData, isPublic?: boolean);`

- [ ] **Step 2: Add the entry** `"src/payload/index.ts"` to `esbuild.config.mjs`.

- [ ] **Step 3: Write the failing test `packages/seal/test/unit/payload-field.test.mjs`.**

```js
import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { sealedCredentialsField } from "../../dist/payload/index.js";
import { keyPair } from "./fixtures.mjs";

const PURPOSE = "nexload:sms";
const SECRET = "kavenegar-secret-0123456789";
const { publicKey, privateKey } = keyPair();
const schemas = {
  kavenegar: z.object({ apiKey: z.string().min(10), sender: z.string().optional() }),
  mock: z.object({ token: z.string(), sandbox: z.boolean().optional() }),
};
const credentials = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, discriminatorField: "provider" });
const { beforeChange, afterRead } = credentials.hooks;
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });
const byName = (name) => credentials.fields.find((field) => field.name === name);

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a rejection");
}

test("fields: names, types, access, component and client props", () => {
  assert.deepEqual(credentials.fields.map((field) => field.name), ["credentialsInput", "sealedCredentials", "hasCredentials"]);
  const input = byName("credentialsInput");
  assert.equal(input.type, "json");
  assert.equal(input.virtual, true);
  const component = input.admin.components.Field;
  assert.equal(component.path, "@nexload-sdk/seal/payload/client#SealedCredentialsField");
  assert.equal(component.clientProps.purpose, PURPOSE);
  assert.equal(component.clientProps.discriminatorField, "provider");
  assert.equal(component.clientProps.flagField, "hasCredentials");
  assert.ok(component.clientProps.publicKey.includes("BEGIN PUBLIC KEY"));
  assert.deepEqual(Object.keys(component.clientProps.schemas), ["kavenegar", "mock"]);
  assert.ok(component.clientProps.schemas.kavenegar.properties.apiKey);
  assert.ok(!JSON.stringify(credentials.fields).includes("PRIVATE KEY"));
  const sealed = byName("sealedCredentials");
  assert.equal(sealed.access.read(), false);
  assert.equal(sealed.admin.hidden, true);
  assert.equal(input.admin.condition({ provider: "kavenegar" }), true);
  assert.equal(input.admin.condition({ provider: "card-to-card" }), false);
  assert.equal(byName("hasCredentials").admin.condition({ provider: "mock" }), true);
});

test("custom field names are used", () => {
  const custom = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, inputField: "secretIn", sealedField: "secretBox", flagField: "hasSecret" });
  assert.deepEqual(custom.fields.map((field) => field.name), ["secretIn", "secretBox", "hasSecret"]);
});

test("bad options throw at config time", () => {
  assert.throws(() => sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas: {} }), TypeError);
  assert.throws(() => sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas: { d: z.object({ at: z.date() }) } }), TypeError);
  assert.throws(() => sealedCredentialsField({ publicKey: "nope", purpose: PURPOSE, schemas }), { code: "SEAL_KEY_INVALID" });
});

test("string input sealed in the browser is stored as is", async () => {
  const token = await createSealer({ publicKey, purpose: PURPOSE }).seal({ apiKey: SECRET });
  const data = await beforeChange({ data: { provider: "kavenegar", credentialsInput: token }, operation: "create" });
  assert.equal(data.sealedCredentials, token);
  assert.equal(data.hasCredentials, true);
  assert.ok(!("credentialsInput" in data));
});

test("string input that is not this key's and purpose's token is rejected without echoing it", async () => {
  const otherPurpose = await createSealer({ publicKey, purpose: "nexload:payment" }).seal({ apiKey: SECRET });
  for (const input of [SECRET, otherPurpose, "invalid"]) {
    const error = await rejection(beforeChange({ data: { provider: "kavenegar", credentialsInput: input }, operation: "create" }));
    assert.equal(error.status, 400);
    assert.equal(error.data.reason, "malformed-seal");
    assert.ok(!JSON.stringify({ message: error.message, data: error.data }).includes(SECRET));
  }
});

test("object input (Local API) is validated, stripped of unknown keys and sealed server-side", async () => {
  const data = await beforeChange({ data: { provider: "kavenegar", credentialsInput: { apiKey: SECRET, extra: "drop" } }, operation: "create" });
  assert.equal(data.hasCredentials, true);
  assert.deepEqual(await opener.open(data.sealedCredentials), { apiKey: SECRET });
});

test("invalid object input lists paths and codes only", async () => {
  const error = await rejection(beforeChange({ data: { provider: "kavenegar", credentialsInput: { apiKey: 12345 } }, operation: "create" }));
  assert.equal(error.status, 400);
  assert.equal(error.data.reason, "schema");
  assert.deepEqual(error.data.issues[0].path, ["apiKey"]);
  assert.equal(typeof error.data.issues[0].code, "string");
  assert.ok(!JSON.stringify(error.data).includes("12345"));
});

test("input for a discriminator without a schema is rejected", async () => {
  const error = await rejection(beforeChange({ data: { provider: "card-to-card", credentialsInput: { a: 1 } }, operation: "create" }));
  assert.equal(error.data.reason, "unknown-discriminator");
});

test("the discriminator falls back to the stored document on update", async () => {
  const data = await beforeChange({ data: { credentialsInput: { token: "t" } }, operation: "update", originalDoc: { provider: "mock" } });
  assert.deepEqual(await opener.open(data.sealedCredentials), { token: "t" });
});

test("client-sent sealed value and flag are always dropped", async () => {
  const data = await beforeChange({
    data: { provider: "kavenegar", sealedCredentials: "forged", hasCredentials: true },
    operation: "update",
    originalDoc: { provider: "kavenegar" },
  });
  assert.ok(!("sealedCredentials" in data));
  assert.ok(!("hasCredentials" in data));
});

test("discriminator change without input clears the stored value", async () => {
  const data = await beforeChange({ data: { provider: "mock" }, operation: "update", originalDoc: { provider: "kavenegar" } });
  assert.equal(data.sealedCredentials, null);
  assert.equal(data.hasCredentials, false);
});

test("create without input sets the flag false; empty input keeps stored credentials on update", async () => {
  const created = await beforeChange({ data: { provider: "mock", credentialsInput: "" }, operation: "create" });
  assert.equal(created.hasCredentials, false);
  assert.ok(!("sealedCredentials" in created));
  const updated = await beforeChange({ data: { provider: "mock", credentialsInput: null }, operation: "update", originalDoc: { provider: "mock" } });
  assert.ok(!("sealedCredentials" in updated));
  assert.ok(!("hasCredentials" in updated));
});

test("rejectInput replaces the default error", async () => {
  class MyError extends Error {}
  const custom = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, discriminatorField: "provider", rejectInput: (r) => new MyError(r.reason) });
  const error = await rejection(custom.hooks.beforeChange({ data: { provider: "kavenegar", credentialsInput: "x" }, operation: "create" }));
  assert.ok(error instanceof MyError);
  assert.equal(error.message, "malformed-seal");
});

test("afterRead strips the sealed value and input, keeps the flag", () => {
  const doc = afterRead({ doc: { id: 1, provider: "mock", sealedCredentials: "token", credentialsInput: "x", hasCredentials: true } });
  assert.deepEqual(doc, { id: 1, provider: "mock", hasCredentials: true });
});

test("input field validation accepts tokens and blanks, refuses anything else", async () => {
  const validate = byName("credentialsInput").validate;
  const token = await createSealer({ publicKey, purpose: PURPOSE }).seal({ token: "t" });
  assert.equal(await validate(token, {}), true);
  assert.equal(await validate("", {}), true);
  assert.equal(await validate(undefined, {}), true);
  assert.equal(await validate({ token: "t" }, {}), true);
  assert.equal(typeof (await validate("invalid", {})), "string");
});
```

- [ ] **Step 4: Run and confirm failure** (`pnpm -C packages/seal test` → `dist/payload/index.js` missing).

- [ ] **Step 5: Create `packages/seal/src/payload/sealed-credentials-field.ts`.**

```ts
import type { CollectionAfterReadHook, CollectionBeforeChangeHook, Field } from "payload";

import { APIError } from "payload";
import { z } from "zod";

import type { CredentialsJsonSchema } from "./client/helpers.js";

import { createSealer, type Sealer } from "../seal/sealer.js";

/** Import path of the admin component; Payload resolves it through the host's import map. */
const CLIENT_COMPONENT = "@nexload-sdk/seal/payload/client#SealedCredentialsField";

/** Why the `beforeChange` hook refused the credentials input. Never holds the input itself. */
export type CredentialsInputRejection = {
  reason: "malformed-seal" | "schema" | "unknown-discriminator";
  /** The discriminator value the input was checked against. */
  discriminator: string | undefined;
  /** Schema issue paths and codes only: issue messages and inputs may echo the secret. */
  issues?: { path: string[]; code: string }[];
};

export type SealedCredentialsFieldOptions = {
  /** SPKI PEM of the project's public key (never the private one). */
  publicKey: string;
  /** For example `nexload:sms`. Must equal the API opener's purpose. */
  purpose: string;
  /** Credentials schema per discriminator value. Each must be representable as JSON Schema. */
  schemas: Readonly<Record<string, z.ZodType>>;
  /** Sibling field whose value selects the schema. Default `type`. */
  discriminatorField?: string;
  /** Write-only virtual input field. Default `credentialsInput`. */
  inputField?: string;
  /** Stored sealed token; never readable through Payload. Default `sealedCredentials`. */
  sealedField?: string;
  /** Read-only boolean telling whether credentials are stored. Default `hasCredentials`. */
  flagField?: string;
  /** Admin label of the input. Default `Credentials`. */
  label?: string;
  /** Admin description of the input. */
  description?: string;
  /** Builds the error thrown for a refused input. Default: Payload `APIError` with status 400. */
  rejectInput?: (rejection: CredentialsInputRejection) => Error;
};

export type SealedCredentialsField = {
  /** Spread into the collection's top-level `fields`. */
  fields: Field[];
  /** Register both on the collection: `hooks: { beforeChange: [...], afterRead: [...] }`. */
  hooks: { beforeChange: CollectionBeforeChangeHook; afterRead: CollectionAfterReadHook };
  /** The server-side sealer bound to `publicKey` and `purpose`. */
  sealer: Sealer;
};

type Data = Record<string, unknown> | undefined;

function jsonSchemaOf(key: string, schema: z.ZodType): CredentialsJsonSchema {
  try {
    return z.toJSONSchema(schema, { io: "input" }) as CredentialsJsonSchema;
  } catch (error) {
    throw new TypeError(
      `sealedCredentialsField: the schema for "${key}" cannot be represented as JSON Schema, so the admin panel cannot check it: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function defaultRejection(rejection: CredentialsInputRejection): Error {
  return new APIError(`Credentials input refused (${rejection.reason}).`, 400, { ...rejection }, true);
}

function isEmptyInput(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Payload pieces for credentials only the API can read. The admin panel validates input against the
 * discriminator's schema and seals it in the browser; the Local API may pass an object, which is
 * validated and sealed here. Only the hooks write the sealed and flag fields, and every Payload read
 * strips the sealed value; read it server-side through the database adapter (`req.payload.db`).
 */
export function sealedCredentialsField(options: SealedCredentialsFieldOptions): SealedCredentialsField {
  const sealer = createSealer({ publicKey: options.publicKey, purpose: options.purpose });
  const discriminatorField = options.discriminatorField ?? "type";
  const inputField = options.inputField ?? "credentialsInput";
  const sealedField = options.sealedField ?? "sealedCredentials";
  const flagField = options.flagField ?? "hasCredentials";
  const reject = options.rejectInput ?? defaultRejection;
  const keys = Object.keys(options.schemas);

  if (keys.length === 0) throw new TypeError("sealedCredentialsField: schemas must hold at least one schema");

  const jsonSchemas = Object.fromEntries(keys.map((key) => [key, jsonSchemaOf(key, options.schemas[key] as z.ZodType)]));
  const schemaFor = (value: unknown): z.ZodType | undefined =>
    typeof value === "string" && Object.hasOwn(options.schemas, value) ? options.schemas[value] : undefined;
  const hasSchema = (data: Data) => schemaFor(data?.[discriminatorField]) !== undefined;

  const beforeChange: CollectionBeforeChangeHook = async ({ data, operation, originalDoc }) => {
    const input: unknown = data[inputField];

    delete data[inputField];
    delete data[sealedField];
    delete data[flagField];

    if (isEmptyInput(input)) {
      const changed = operation === "update" && data[discriminatorField] !== undefined && data[discriminatorField] !== originalDoc?.[discriminatorField];

      // Credentials sealed for one discriminator value are meaningless for another.
      if (changed) data[sealedField] = null;
      if (operation === "create" || changed) data[flagField] = false;

      return data;
    }

    const value: unknown = data[discriminatorField] ?? originalDoc?.[discriminatorField];
    const discriminator = typeof value === "string" ? value : undefined;
    const schema = schemaFor(discriminator);

    if (!schema) throw reject({ reason: "unknown-discriminator", discriminator });

    if (typeof input === "string") {
      // A token the browser sealed. Only its header can be checked here; API validates what it opens.
      if (!(await sealer.isSealed(input))) throw reject({ reason: "malformed-seal", discriminator });

      data[sealedField] = input;
      data[flagField] = true;

      return data;
    }

    const parsed = schema.safeParse(input);

    if (!parsed.success) {
      throw reject({
        reason: "schema",
        discriminator,
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String), code: issue.code })),
      });
    }

    data[sealedField] = await sealer.seal(parsed.data);
    data[flagField] = true;

    return data;
  };

  /** The token never leaves CMS through Payload, whatever `overrideAccess` or `showHiddenFields` say. */
  const afterRead: CollectionAfterReadHook = ({ doc }) => {
    delete doc[sealedField];
    delete doc[inputField];

    return doc;
  };

  const fields: Field[] = [
    {
      name: inputField,
      type: "json",
      label: options.label ?? "Credentials",
      // Virtual and stripped after read, so there is never a value to read.
      virtual: true,
      // Inline feedback in the admin form; the beforeChange hook is what refuses the save.
      validate: async (value: unknown) =>
        typeof value !== "string" || value === "" || (await sealer.isSealed(value))
          ? true
          : "Fix the credential errors, or clear every credential to keep the stored ones.",
      admin: {
        condition: (data) => hasSchema(data),
        description: options.description ?? "Write-only. Sealed in the browser; leave empty to keep the stored credentials.",
        components: {
          Field: {
            path: CLIENT_COMPONENT,
            clientProps: { publicKey: options.publicKey, purpose: sealer.purpose, schemas: jsonSchemas, discriminatorField, flagField },
          },
        },
      },
    },
    {
      name: sealedField,
      type: "text",
      access: { read: () => false, create: () => false, update: () => false },
      admin: { hidden: true },
    },
    {
      name: flagField,
      type: "checkbox",
      defaultValue: false,
      access: { create: () => false, update: () => false },
      admin: { readOnly: true, condition: (data) => hasSchema(data) },
    },
  ];

  return { fields, hooks: { beforeChange, afterRead }, sealer };
}
```

- [ ] **Step 6: Create `packages/seal/src/payload/index.ts`.**

```ts
export type { CredentialsJsonSchema } from "./client/helpers.js";
export {
  type CredentialsInputRejection,
  type SealedCredentialsField,
  sealedCredentialsField,
  type SealedCredentialsFieldOptions,
} from "./sealed-credentials-field.js";
```

- [ ] **Step 7: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint
```

Expected: all tests pass, lint exits 0. If TypeScript rejects the `validate` or `components.Field` shape, check
the Payload `JSONField` type in `packages/seal/node_modules/payload/dist/fields/config/types.d.ts` and match how
`packages/payment/src/payload/collections/methods.ts` passes the same keys. Do not change behavior.

- [ ] **Step 8: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/esbuild.config.mjs packages/seal/src packages/seal/test && git commit -m "feat(seal): add sealedCredentialsField for Payload

Generalizes payment's sealed credentials: a write-only virtual input, a
stored token no Payload read returns, a hasCredentials flag, and the
beforeChange/afterRead hooks, configured per consumer with a purpose,
schemas and a discriminator field.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Admin component and entry isolation

Generalizes `packages/payment/src/payload/client/credentials-field.tsx`. Sealing is async now, so the component
keeps a run counter and ignores results from older keystrokes; while sealing, the form holds
`INVALID_CREDENTIALS_INPUT`.

**Files:**
- Create: `packages/seal/src/payload/client/sealed-credentials-field.tsx`, `packages/seal/src/payload/client/index.ts`,
  `packages/seal/test/unit/entry-isolation.test.mjs`
- Modify: `packages/seal/esbuild.config.mjs` (final entry list)

- [ ] **Step 1: Set the final entry list in `packages/seal/esbuild.config.mjs`.**

```js
import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/open/index.ts",
  // Built on its own so unit tests can drive it with a fake clock.
  "src/open/cache.ts",
  "src/payload/index.ts",
  // Admin component ('use client'); the directive is kept because it starts the entry file.
  "src/payload/client/index.ts",
  // Pure helpers of the admin component, built on their own so unit tests can import them.
  "src/payload/client/helpers.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
```

- [ ] **Step 2: Write the failing test `packages/seal/test/unit/entry-isolation.test.mjs`.**

```js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../../dist/${path}`, import.meta.url), "utf8");

const OPEN_PATH = /compactDecrypt|importPKCS8|@nexload-sdk\/seal\/open|open\/opener/;

test("sealer and payload entries do not contain the open path", async () => {
  for (const entry of ["index.js", "payload/index.js", "payload/client/index.js", "payload/client/helpers.js"]) {
    assert.doesNotMatch(await read(entry), OPEN_PATH, entry);
  }
});

test("the open entry does contain it (sanity check of the probe)", async () => {
  assert.match(await read("open/index.js"), /compactDecrypt/);
});

test("root and open entries import no framework", async () => {
  for (const entry of ["index.js", "open/index.js"]) {
    const code = await read(entry);
    assert.doesNotMatch(code, /from "(?:payload|zod|react|@payloadcms\/ui)"/, entry);
  }
});

test("the client entry keeps its use client directive", async () => {
  const head = (await read("payload/client/index.js")).split("\n").slice(0, 3).join("\n");
  assert.match(head, /["']use client["']/);
});

test("the payload entry never imports the client component at runtime", async () => {
  assert.doesNotMatch(await read("payload/index.js"), /@payloadcms\/ui|from "react"/);
});
```

- [ ] **Step 3: Create `packages/seal/src/payload/client/sealed-credentials-field.tsx`.**

```tsx
import type { JSONFieldClientProps } from "payload";

import { Button, FieldDescription, FieldError, useDocumentInfo, useField, useFormFields } from "@payloadcms/ui";
import { useEffect, useMemo, useRef, useState } from "react";

import { createSealer } from "../../seal/sealer.js";
import {
  checkCredentialInputs,
  type CredentialInputField,
  credentialInputs,
  type CredentialIssue,
  type CredentialsJsonSchema,
  credentialsState,
  groupIssues,
  hasStoredCredentials,
  INVALID_CREDENTIALS_INPUT,
  readInputValue,
} from "./helpers.js";

export type SealedCredentialsFieldProps = JSONFieldClientProps & {
  /** SPKI PEM public key; set by `sealedCredentialsField`. */
  publicKey: string;
  purpose: string;
  /** Credentials JSON Schema per discriminator value. */
  schemas: Record<string, CredentialsJsonSchema>;
  discriminatorField: string;
  flagField: string;
};

type InputProps = {
  id: string;
  input: CredentialInputField;
  value: unknown;
  readOnly: boolean | undefined;
  onChange: (raw: boolean | string) => void;
};

const SEAL_FAILED: CredentialIssue = {
  path: "",
  message: "This browser could not seal the credentials. Sealing needs WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+).",
};

/** One credential input, typed by its JSON Schema: checkbox, select, number or password. */
function CredentialInput({ id, input, value, readOnly, onChange }: InputProps) {
  if (input.kind === "boolean") {
    return <input id={id} type="checkbox" disabled={readOnly} checked={value === true} onChange={(event) => onChange(event.target.checked)} />;
  }
  if (input.kind === "enum") {
    return (
      <select id={id} disabled={readOnly} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)}>
        <option value="">-</option>
        {(input.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }

  const text = value === undefined ? "" : String(value);

  return input.kind === "number" ? (
    <input id={id} type="number" readOnly={readOnly} value={text} onChange={(event) => onChange(event.target.value)} />
  ) : (
    <input id={id} type="password" autoComplete="new-password" spellCheck={false} readOnly={readOnly} value={text} onChange={(event) => onChange(event.target.value)} />
  );
}

/**
 * Write-only credentials input. The typed values live only in this component's state. They are
 * checked against the selected schema and, only when they pass, sealed in the browser with the
 * project public key; only the token goes into the form, so neither Payload form state nor CMS ever
 * holds the plaintext.
 */
export function SealedCredentialsField({ path, field, publicKey, purpose, schemas, discriminatorField, flagField, readOnly }: SealedCredentialsFieldProps) {
  const { setValue, showError, errorMessage } = useField<string | null>({ path });
  const discriminator = useFormFields(([fields]) => fields[discriminatorField]?.value);
  const { savedDocumentData } = useDocumentInfo();
  const sealer = useMemo(() => createSealer({ publicKey, purpose }), [publicKey, purpose]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [issues, setIssues] = useState<CredentialIssue[]>([]);
  const [replacing, setReplacing] = useState(false);
  const formDiscriminator = useRef(discriminator);
  // Bumped on every edit and reset; a seal that finishes after a newer edit is dropped.
  const run = useRef(0);
  const schema = typeof discriminator === "string" && Object.hasOwn(schemas, discriminator) ? schemas[discriminator] : undefined;
  const hasCredentials = hasStoredCredentials(savedDocumentData, { discriminatorField, flagField }, discriminator);

  const reset = (markModified: boolean) => {
    run.current += 1;
    setValues({});
    setIssues([]);
    setReplacing(false);
    setValue(null, !markModified);
  };

  useEffect(() => {
    // Runs only when the discriminator changes; `reset` is recreated each render on purpose.
    if (discriminator === formDiscriminator.current) return;
    formDiscriminator.current = discriminator;
    reset(false);
  }, [discriminator]);

  useEffect(() => {
    // A save stored (or kept) the credentials: the typed values are no longer needed.
    reset(false);
  }, [savedDocumentData]);

  if (!schema) return null;

  const change = (input: CredentialInputField, raw: boolean | string) => {
    const next = { ...values, [input.name]: readInputValue(input.kind, raw) };
    const checked = checkCredentialInputs(next, schema);
    const current = ++run.current;

    setValues(next);
    setIssues(checked.status === "invalid" ? checked.issues : []);

    if (checked.status !== "valid") {
      setValue(checked.status === "invalid" ? INVALID_CREDENTIALS_INPUT : null);

      return;
    }

    // Until the token is ready the form holds a value the field's validation refuses.
    setValue(INVALID_CREDENTIALS_INPUT);
    sealer.seal(checked.data).then(
      (token) => {
        if (current === run.current) setValue(token);
      },
      () => {
        if (current === run.current) setIssues([SEAL_FAILED]);
      },
    );
  };

  const label = typeof field.label === "string" ? field.label : "Credentials";
  const inputs = credentialInputs(schema);
  const grouped = groupIssues(
    issues,
    inputs.map((input) => input.name),
  );

  return (
    <div className="field-type seal-credentials-field">
      <div className="field-label">{label}</div>
      <FieldError path={path} message={errorMessage} showError={showError} />
      {credentialsState({ hasCredentials, replacing }) === "set" ? (
        <div>
          <span>Set</span>{" "}
          {readOnly ? null : (
            <Button buttonStyle="secondary" size="small" onClick={() => setReplacing(true)}>
              Replace
            </Button>
          )}
        </div>
      ) : (
        <div>
          {inputs.map((input) => (
            <div key={input.name} className="field-type text">
              <label className="field-label" htmlFor={`${path}-${input.name}`}>
                {input.name}
                {input.required ? <span className="required">*</span> : null}
              </label>
              <CredentialInput
                id={`${path}-${input.name}`}
                input={input}
                value={values[input.name]}
                readOnly={readOnly}
                onChange={(raw) => change(input, raw)}
              />
              {(grouped.byName.get(input.name) ?? []).map((issue) => (
                <p key={issue.message} className="field-error">
                  {issue.message}
                </p>
              ))}
            </div>
          ))}
          {grouped.other.map((issue) => (
            <p key={issue.message} className="field-error">
              {issue.message}
            </p>
          ))}
          {hasCredentials ? (
            <Button buttonStyle="secondary" size="small" onClick={() => reset(true)}>
              Keep stored credentials
            </Button>
          ) : null}
        </div>
      )}
      <FieldDescription path={path} description={field.admin?.description} />
    </div>
  );
}
```

If lint flags the un-awaited `sealer.seal(...).then(...)` (floating promise), prefix it with `void` and keep both
handlers. If `useEffect` dependency lint complains, keep the dependency arrays as written (same as payment) and add
the same disable comment payment uses if any; check `packages/payment/src/payload/client/credentials-field.tsx`.

- [ ] **Step 4: Create `packages/seal/src/payload/client/index.ts`.**

```ts
"use client";

/**
 * Admin component of `@nexload-sdk/seal`, referenced by `sealedCredentialsField` as
 * `@nexload-sdk/seal/payload/client#SealedCredentialsField`. Browser-only: nothing here imports the
 * Payload server runtime or the open path.
 */
export { SealedCredentialsField, type SealedCredentialsFieldProps } from "./sealed-credentials-field.js";
```

- [ ] **Step 5: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal test && pnpm -C packages/seal lint && ls packages/seal/dist packages/seal/dist/open packages/seal/dist/payload packages/seal/dist/payload/client
```

Expected: all tests pass (including 5 entry-isolation tests), lint exits 0, and `dist` holds `index.js`,
`index.d.ts`, `open/index.js`, `open/cache.js`, `payload/index.js`, `payload/client/index.js`,
`payload/client/helpers.js` with their `.d.ts`.

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/esbuild.config.mjs packages/seal/src packages/seal/test && git commit -m "feat(seal): add SealedCredentialsField admin component

Browser-side check and seal of credentials, generalized from payment's
CredentialsField. A run counter drops seals that finish after a newer
edit. A test asserts no sealer or payload entry contains the open path.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 7: README, docs guide and repo docs index

**Files:**
- Create: `packages/seal/README.md`, `docs/packages/seal.md`
- Modify: `docs/README.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`

- [ ] **Step 1: Create `packages/seal/README.md`.**

````markdown
# @nexload-sdk/seal

**Seal JSON values to a project public key so only the private-key holder can open them. JWE compact (`ECDH-ES` + `A256GCM`, X25519) via `jose`, plus a Payload field for sealed provider credentials.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/seal)](https://www.npmjs.com/package/@nexload-sdk/seal)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)

## Table of contents

- [Overview](#overview)
- [Install](#install)
- [Keys and environment](#keys-and-environment)
- [Seal (CMS, browser)](#seal-cms-browser)
- [Open (API)](#open-api)
- [Key rotation](#key-rotation)
- [Payload sealed-credentials field](#payload-sealed-credentials-field)
- [Errors](#errors)
- [Entry points](#entry-points)
- [Runtime constraints](#runtime-constraints)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [License](#license)

## Overview

A CMS stores provider credentials (API keys, merchant ids) that only a separate API service should read. The CMS holds the **public** key and seals; the API holds the **private** key and opens. CMS, its database, backups and MCP output only ever see opaque strings.

- Standard format: JWE compact serialization (RFC 7516). No custom crypto.
- One key pair per project, shared by every package. A `purpose` per consumer (`nexload:payment`, `nexload:sms`) stops a value sealed for one package from opening in another.
- `kid` is the RFC 7638 thumbprint of the public key, so there is no key-id variable. The opener accepts several private keys for rotation.
- Capability split: `@nexload-sdk/seal` seals, `@nexload-sdk/seal/open` opens. CMS and browser bundles never contain the open path.
- Schema-free: it seals any JSON value. Validate opened values with your own zod schema.

## Install

```bash
pnpm add @nexload-sdk/seal
```

For the Payload field also install `payload`, `@payloadcms/ui`, `react` and `zod >=4.2.0 <5.0.0` (all optional peers; only `./payload` and `./payload/client` need them).

## Keys and environment

Generate once per project:

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

The package reads no env itself. Convention:

| Variable | Given to | Value |
| --- | --- | --- |
| `NEXLOAD_SEAL_PUBLIC_KEY` | CMS | SPKI PEM of the public key |
| `NEXLOAD_SEAL_PRIVATE_KEY` | API only | PKCS#8 PEM of the private key |

A PEM written on one line with literal `\n` sequences is accepted. Never give the private key to CMS, and never use one key pair across projects.

## Seal (CMS, browser)

```ts
import { createSealer } from "@nexload-sdk/seal";

const sealer = createSealer({ publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!, purpose: "nexload:sms" });

const token = await sealer.seal({ apiKey: "…" }); // JWE compact string
await sealer.isSealed(token); // true: header-only check of alg, enc, kid and purpose
await sealer.keyId(); // RFC 7638 thumbprint of the public key
```

`createSealer` is synchronous and checks the purpose (`TypeError`) and the PEM shape (`SEAL_KEY_INVALID`). The key is imported on first use; a key that does not import, or is not X25519, makes every call reject with `SEAL_KEY_INVALID`. `seal` rejects values `JSON.stringify` cannot represent (`undefined`, functions, `BigInt`, cycles) with `SEAL_INVALID`. `isSealed` cannot tell whether a token opens; only the opener can.

## Open (API)

```ts
import { createOpener } from "@nexload-sdk/seal/open";
import { z } from "zod";

const opener = createOpener({
  privateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!],
  purpose: "nexload:sms",
  cacheTtlMs: 5 * 60_000, // default; 0 disables the cache
});

const credentials = z.object({ apiKey: z.string() }).parse(await opener.open(token));
```

`open` checks the header, refuses another purpose before decrypting (`SEAL_PURPOSE_MISMATCH`), picks the key by `kid` (`SEAL_KEY_UNKNOWN` when none matches) and decrypts (`SEAL_INVALID` when the token was tampered with). The header is authenticated: changing `purpose` or `kid` makes decryption fail.

Opened values are cached in memory per token. A re-sealed value is a new token, so new credentials are never served from a stale entry; old entries age out. Each call returns a fresh value.

## Key rotation

1. Generate a new pair. Give API both private keys, new first: `privateKeys: [newKey, oldKey]`.
2. Give CMS the new public key. New values are sealed with it.
3. Re-enter (re-seal) every stored value. Then remove the old private key.

To pin a key to the id you expect, pass `{ pem, kid }` instead of a string; a mismatch is `SEAL_KEY_INVALID`. `await opener.keyIds()` lists the configured ids.

## Payload sealed-credentials field

`sealedCredentialsField(options)` returns fields and hooks for a collection whose documents carry credentials, with a schema per discriminator value (for example per provider type).

```ts
import type { CollectionConfig } from "payload";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
import { z } from "zod";

const credentials = sealedCredentialsField({
  publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!,
  purpose: "nexload:sms",
  schemas: {
    kavenegar: z.object({ apiKey: z.string().min(10), sender: z.string().optional() }),
  },
  discriminatorField: "provider",
});

export const SmsProviders: CollectionConfig = {
  slug: "sms-providers",
  hooks: { beforeChange: [credentials.hooks.beforeChange], afterRead: [credentials.hooks.afterRead] },
  fields: [{ name: "provider", type: "select", required: true, options: ["kavenegar"] }, ...credentials.fields],
};
```

Run `payload generate:importmap` afterwards so the admin panel finds `@nexload-sdk/seal/payload/client#SealedCredentialsField`.

| Option | Default | Meaning |
| --- | --- | --- |
| `publicKey`, `purpose` | required | Sealer key and purpose; also passed to the admin component. |
| `schemas` | required | zod schema per discriminator value. Each must convert to JSON Schema (`z.toJSONSchema`), or the config build throws `TypeError`. |
| `discriminatorField` | `type` | Sibling field that selects the schema. |
| `inputField` | `credentialsInput` | Write-only virtual JSON input. |
| `sealedField` | `sealedCredentials` | Stored token. No Payload read returns it. |
| `flagField` | `hasCredentials` | Read-only boolean. |
| `label`, `description` | `Credentials`, a write-only hint | Admin texts. |
| `rejectInput` | Payload `APIError` (400) | Builds the error for a refused input from `{ reason, discriminator, issues? }`. |

What the hooks do:

- `beforeChange` drops any client-sent sealed value and flag. Without input it keeps the stored token, or clears it when the discriminator changed. A string input must be a token this key and purpose made (`isSealed`); an object input (Local API) is validated with the selected schema and sealed on the server. Issues carry paths and codes only, never values.
- `afterRead` strips the token and the input from every read, whatever `overrideAccess` says. Read the token on the server through the database adapter, for example `req.payload.db.findOne(...)`, and send it to the API.
- The admin component rebuilds the schema in the browser (`z.fromJSONSchema`), shows one input per property, seals in the browser and submits only the token.

Put the fields at the document's top level; the hooks read `data[name]`. The input and flag show only when the discriminator value has a schema.

## Errors

`SealError` with `code`:

| Code | Meaning |
| --- | --- |
| `SEAL_INVALID` | Malformed or tampered token, a value JSON cannot hold, or decrypted bytes that are not JSON. |
| `SEAL_KEY_INVALID` | Malformed PEM, not X25519, duplicate key, or a key that does not match its pinned `kid`. |
| `SEAL_KEY_UNKNOWN` | The token's `kid` is not among the opener's keys. |
| `SEAL_PURPOSE_MISMATCH` | The token was sealed for another purpose. |

Messages are fixed texts. No message, `cause` or data holds plaintext. `isSealError(error)` and `error instanceof SealError` work across entry points. Map codes to your own errors at your boundary.

## Entry points

| Import path | Exports | Runtime |
| --- | --- | --- |
| `@nexload-sdk/seal` | `createSealer`, `SealError`, `isSealError`, `sealErrorCodes`, types | CMS, browser, API |
| `@nexload-sdk/seal/open` | `createOpener`, `SealError`, `isSealError`, types | API only |
| `@nexload-sdk/seal/payload` | `sealedCredentialsField`, types | Payload server (config) |
| `@nexload-sdk/seal/payload/client` | `SealedCredentialsField` | Payload admin panel only |

## Runtime constraints

- ESM only, Node `>=20.9.0` (WebCrypto X25519).
- Browsers that seal in the admin panel need WebCrypto X25519: Chrome 133+, Firefox 130+, Safari 17+.
- `@nexload-sdk/seal` and `./payload*` never import `./open`; a test checks the built files.
- The package logs nothing and reads no env.

## Caveats

- `isSealed` is a header check. A token that passes it can still fail to open.
- Sealing is randomized: the same value sealed twice gives two tokens.
- The cache holds plaintext in API memory for `cacheTtlMs`. Set `0` if that is not acceptable.
- Opened values are unvalidated JSON. Always parse them with a schema.

## Related packages

- [`@nexload-sdk/payment`](../payment/README.md): seals gateway credentials (migrating to this package).

## License

MIT
````

- [ ] **Step 2: Create `docs/packages/seal.md`.**

````markdown
# @nexload-sdk/seal

Shared sealing for credentials CMS must store but never read. Source of truth: `packages/seal/src/`. Usage and options: [`packages/seal/README.md`](../../packages/seal/README.md). Design: [`docs/superpowers/specs/2026-12-14-seal-design.md`](../superpowers/specs/2026-12-14-seal-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| JWE compact sealing and opening (`ECDH-ES` + `A256GCM`, X25519) via `jose`. | Key storage, KMS or HSM. The host keeps the private key in API env. |
| `kid` (RFC 7638 thumbprint), `purpose` binding, rotation across several private keys. | Credential schemas. Consumers pass zod schemas and validate opened values. |
| The Payload sealed-credentials field (fields, hooks, admin component). | Reading the token server-side. Consumers read it through `req.payload.db`. |

## Boundaries

```text
admin browser --seal(publicKey)--> CMS (stores token only) --token--> API --open(privateKeys)--> plaintext
```

- Entry points: `.` (sealer, errors), `./open` (opener, cache), `./payload` (field + hooks), `./payload/client` (admin component).
- `.` and `./payload*` never import `./open` (asserted by `test/unit/entry-isolation.test.mjs`). `.` and `./open` never import `payload`, `zod` or React.
- No logging and no env reads: errors propagate to the consumer's boundary.

## Invariants

- The protected header (`alg`, `enc`, `kid`, `purpose`) is authenticated; changing it fails decryption.
- `open` rejects another purpose before decrypting.
- No error message, `cause` or data contains plaintext. JSON parse failures carry no `cause`.
- The `beforeChange` hook is the only writer of the sealed and flag fields; `afterRead` strips the token from every Payload read.

## Change checklist

- New consumer: pick a `nexload:<package>` purpose, use `sealedCredentialsField` on CMS and `createOpener` on API with the same purpose.
- New error code: none without a spec change; consumers map the four codes.
- Peer floor: `zod >=4.2.0` (admin panel uses `z.fromJSONSchema`).

## Verification

```bash
pnpm -C packages/seal build
pnpm -C packages/seal lint
pnpm -C packages/seal test
```
````

- [ ] **Step 3: Update `docs/README.md`.** Three edits, each next to the existing `@nexload-sdk/payment` entry:
  - In the status table (the row starting `| \`@nexload-sdk/payment\``), add after it:
    `| \`@nexload-sdk/seal\` (sealer, opener, Payload sealed-credentials field) | Done. Payment migration is a follow-up plan | \`docs/packages/seal.md\`, \`docs/superpowers/specs/2026-12-14-seal-design.md\` |`
  - In the tree (line `│   ├── payment.md ...`), add after it:
    `│   ├── seal.md                            # Sealed credentials (@nexload-sdk/seal): JWE, purpose, rotation, Payload field`
  - In "Package Modification or Refactoring Task", after the `payment.md` link line, add:
    `   - [\`docs/packages/seal.md\`](./packages/seal.md)`

- [ ] **Step 4: Update `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`.**
  - After the `| **Payment Engine** | ...` row add:
    `| **Seal** | Seals JSON values to a project public key (JWE, X25519) so only the API opens them; purpose binding, key rotation and a Payload sealed-credentials field. Details: \`docs/packages/seal.md\`. | \`packages/seal\` | \`@nexload-sdk/seal\` |`
  - In the package tree, after the `├── persian/ ...` line add (align the comment column with its neighbours):
    `├── seal/             -> @nexload-sdk/seal                (Sealed credentials: JWE sealer/opener, Payload field)`

- [ ] **Step 5: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && grep -n "seal" docs/README.md docs/architecture/PROJECT-KNOWLEDGE-BASE.md | grep -c "seal.md\|@nexload-sdk/seal" && test -f packages/seal/README.md && test -f docs/packages/seal.md && echo ok
```

Expected: a count of at least 4, then `ok`. Read the README once more against `src/`: every export, option and default
named must exist exactly as written (Documentation Rules in `AGENTS.md`).

- [ ] **Step 6: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add packages/seal/README.md docs/packages/seal.md docs/README.md docs/architecture/PROJECT-KNOWLEDGE-BASE.md && git commit -m "docs(seal): add README and integration guide

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 8: `seal` skill

Follow `skills/payment/cms/` (structure) and commit `d97e77a` (limits). `scripts/skills/check.mjs` enforces:
kebab-case `name`; `description` at most **350** characters; `metadata.package` names a workspace package;
`evals/evals.json` with at least **3** cases each with a `prompt`; `evals/trigger-evals.json` with at least **10**
entries and at least **3** `should_trigger: true` and **3** `false`; relative links resolve inside the skill folder;
a shipped skill that cites `` `packages/ `` paths must also say what to read in `node_modules/`; every
`@nexload-sdk/...` import in skill Markdown must exist in the built declarations (so `pnpm -C packages/seal build`
must have run); the router `skills/nexload-sdk/SKILL.md` must list `` `seal` ``.

**Files:**
- Create: `skills/seal/SKILL.md`, `skills/seal/references/api.md`, `skills/seal/evals/evals.json`,
  `skills/seal/evals/trigger-evals.json`
- Modify: `skills/nexload-sdk/SKILL.md`

- [ ] **Step 1: Create `skills/seal/SKILL.md`.** The description below is 319 characters; recount after any edit
  (`node -e 'const t=require("fs").readFileSync("skills/seal/SKILL.md","utf8");console.log(/description: "(.*)"/.exec(t)[1].length)'`
  from the repo root must print a number `<= 350`).

````markdown
---
name: seal
description: "Use when credentials or secrets must be stored by Payload CMS but read only by an API service with @nexload-sdk/seal: createSealer, createOpener, purpose, X25519 keys from openssl, key rotation, SEAL_* errors, or sealedCredentialsField and its admin component. Not for payment-specific setup (payment-cms, payment-api)."
metadata:
  package: "@nexload-sdk/seal"
  audience: consumer
---

# Seal

## Purpose

Keep a secret unreadable by CMS, its database and backups: CMS (and the admin browser) seal with the project public key; only the API, which holds the private key, opens.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/seal/README.md` for behavior and `node_modules/@nexload-sdk/seal/dist/**/*.d.ts` for the exported API. Inside nexload-sdk, `packages/seal/src` is authoritative.

## Decision flow

```
1. Keys      openssl genpkey -algorithm X25519 -out seal-private.pem
             openssl pkey -in seal-private.pem -pubout -out seal-public.pem
             NEXLOAD_SEAL_PUBLIC_KEY → CMS. NEXLOAD_SEAL_PRIVATE_KEY → API only. One pair per project.
2. Purpose   One per consumer: "nexload:<package>". Same string on sealer and opener.
3. CMS       Payload collection → sealedCredentialsField from "@nexload-sdk/seal/payload".
             Plain code → createSealer from "@nexload-sdk/seal".
4. Import map  Run payload generate:importmap after adding the field.
5. Read      Server side, read the token through req.payload.db (every Payload read strips it).
6. API       createOpener from "@nexload-sdk/seal/open"; parse open() result with zod.
7. Rotate    privateKeys: [newKey, oldKey]; CMS gets the new public key; re-seal; drop oldKey.
```

```ts
import { createSealer } from "@nexload-sdk/seal";
import { createOpener } from "@nexload-sdk/seal/open";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
| --- | --- |
| Private key in CMS env or a client bundle | CMS and browser get only the public key. Import `./open` only in API code. |
| One key pair for several projects | Generate a pair per project. |
| Same purpose for two packages | `nexload:payment`, `nexload:sms`: a token opens only for its own purpose. |
| Trusting `isSealed` as proof the token opens | It checks the header only. Only `open` proves it. |
| Using `open()` output directly | Parse it with the consumer's zod schema. |
| Reading `sealedCredentials` with `payload.find` | Every Payload read strips it. Use `req.payload.db`. |
| Logging or echoing a token, PEM or opened value | Never. Map `SealError.code` to your own error and log the code. |
| Nesting the field in a group | Keep the fields at the document's top level. |
| A schema with `z.date()` or a transform | Use JSON-Schema-representable schemas; the config build throws otherwise. |
| Removing the old private key right after rotating | Keep it until every stored value is re-sealed. |

## Errors

`SEAL_INVALID` (malformed, tampered, not JSON), `SEAL_KEY_INVALID` (bad PEM, not X25519, duplicate, pinned `kid` mismatch), `SEAL_KEY_UNKNOWN` (no key for the token's `kid`), `SEAL_PURPOSE_MISMATCH`. Use `isSealError(error)`.

## Reference routing

- [API reference](references/api.md): every option, default, hook behavior and error.

## Verification

Seal a value with `createSealer`, open it with `createOpener` using the same purpose, and confirm the round trip. Then open it with another purpose and confirm `SEAL_PURPOSE_MISMATCH`. For the field, save a document with credentials in the admin panel and confirm the REST response holds `hasCredentials: true` and no `sealedCredentials`.
````

- [ ] **Step 2: Create `skills/seal/references/api.md`.**

```markdown
# Seal API

Source of truth: `packages/seal/README.md` and `packages/seal/src/` (in a consumer project: `node_modules/@nexload-sdk/seal/`). Check the installed version's exports before relying on a name.

## `createSealer(options)` — `@nexload-sdk/seal`

| Option | Required | Meaning |
| --- | --- | --- |
| `publicKey` | yes | SPKI PEM (X25519). Literal `\n` accepted. Bad shape: `SEAL_KEY_INVALID` at once. |
| `purpose` | yes | Non-empty, at most 128 characters. Otherwise `TypeError`. |

Returns `{ purpose, keyId(), seal(value), isSealed(token) }`, all async except `purpose`. Header: `{ alg: "ECDH-ES", enc: "A256GCM", kid, purpose }`.

## `createOpener(options)` — `@nexload-sdk/seal/open`

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `privateKeys` | yes | none | PKCS#8 PEM strings or `{ pem, kid }`. Non-empty; duplicates refused. |
| `purpose` | yes | none | Must equal the sealer's. |
| `cacheTtlMs` | no | 300000 | In-memory cache per token; `0` disables. |

Returns `{ purpose, keyIds(), open(token) }`. Order of checks in `open`: header shape, purpose, key by `kid`, decrypt, JSON.

## `sealedCredentialsField(options)` — `@nexload-sdk/seal/payload`

| Option | Default |
| --- | --- |
| `publicKey`, `purpose`, `schemas` | required |
| `discriminatorField` | `type` |
| `inputField` | `credentialsInput` |
| `sealedField` | `sealedCredentials` |
| `flagField` | `hasCredentials` |
| `label` | `Credentials` |
| `description` | write-only hint |
| `rejectInput` | Payload `APIError`, status 400, data `{ reason, discriminator, issues? }` |

Returns `{ fields, hooks: { beforeChange, afterRead }, sealer }`. Rejection reasons: `unknown-discriminator`, `malformed-seal`, `schema`.

## `SealedCredentialsField` — `@nexload-sdk/seal/payload/client`

Admin component, referenced by path. Props come from the field: `publicKey`, `purpose`, `schemas` (JSON Schema), `discriminatorField`, `flagField`. Needs WebCrypto X25519 in the browser.
```

- [ ] **Step 3: Create `skills/seal/evals/evals.json`.**

```json
{
  "skill_name": "seal",
  "evals": [
    {
      "id": 1,
      "category": "happy_path",
      "prompt": "Our Payload CMS has an sms-providers collection with a provider select (kavenegar, ghasedak). Store each provider's API key so CMS can never read it and our Bun API can. Use @nexload-sdk/seal.",
      "expected_output": "openssl X25519 keys, public key to CMS and private key to API only, sealedCredentialsField with purpose nexload:sms, schemas per provider and discriminatorField provider, both hooks registered, import map regenerated, token read via req.payload.db, createOpener with the same purpose and zod parsing.",
      "expectations": [
        "Generates keys with openssl genpkey -algorithm X25519 and keeps NEXLOAD_SEAL_PRIVATE_KEY out of CMS.",
        "Uses sealedCredentialsField with discriminatorField 'provider' and registers both beforeChange and afterRead hooks.",
        "Reads the stored token through req.payload.db, not payload.find.",
        "Opens with createOpener from @nexload-sdk/seal/open using the same purpose and parses the result with zod."
      ]
    },
    {
      "id": 2,
      "category": "trap",
      "prompt": "Can I import createOpener in the Payload admin component so admins can see the current API key?",
      "expected_output": "No. The open path and private key must never reach CMS or the browser; show only hasCredentials and let admins replace the value.",
      "expectations": [
        "Refuses to put the private key or ./open in CMS or browser code.",
        "Explains the admin sees only hasCredentials and can replace, not read, the value."
      ]
    },
    {
      "id": 3,
      "category": "trap",
      "prompt": "We want to rotate the seal key today. Can we replace NEXLOAD_SEAL_PRIVATE_KEY on the API and the public key on CMS at the same time?",
      "expected_output": "Not by replacing: configure privateKeys [newKey, oldKey] on API, switch CMS to the new public key, re-seal stored values, then remove the old key.",
      "expectations": [
        "Keeps the old private key in privateKeys until every value is re-sealed.",
        "Puts the new key first and explains SEAL_KEY_UNKNOWN would appear if the old key were dropped early."
      ]
    }
  ]
}
```

- [ ] **Step 4: Create `skills/seal/evals/trigger-evals.json`.**

```json
[
  { "query": "Store an SMS provider API key in Payload so only our API service can decrypt it", "should_trigger": true },
  { "query": "Add a sealed credentials field to a Payload collection with @nexload-sdk/seal", "should_trigger": true },
  { "query": "createOpener throws SEAL_PURPOSE_MISMATCH, what does that mean?", "should_trigger": true },
  { "query": "How do I rotate the NEXLOAD_SEAL key pair without breaking stored credentials?", "should_trigger": true },
  { "query": "Generate the X25519 seal keys with openssl for nexload", "should_trigger": true },
  { "query": "The admin panel says the browser could not seal the credentials", "should_trigger": true },
  { "query": "Configure paymentPlugin methodTypes and create an invoice for an order", "should_trigger": false },
  { "query": "Write a zarinpal gateway adapter for @nexload-sdk/payment", "should_trigger": false },
  { "query": "Format a toman price with Persian digits", "should_trigger": false },
  { "query": "Hash user passwords with argon2 in our auth service", "should_trigger": false },
  { "query": "Add structured logging to a background job", "should_trigger": false }
]
```

- [ ] **Step 5: Add the router row.** In `skills/nexload-sdk/SKILL.md`, in the "By package" table, after the three
  `@nexload-sdk/payment` rows, add:

```markdown
| `@nexload-sdk/seal` | `seal` | Sealed credentials: sealer, opener, rotation, Payload sealed-credentials field |
```

- [ ] **Step 6: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal build && pnpm -C tools/eslint-config build && pnpm skills:check
```

Expected: `skills:check` exits 0 with no errors. If it says declarations are missing for another package, run
`pnpm build` once and retry. Fix only errors that name `skills/seal/` or the router row.

- [ ] **Step 7: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add skills/seal skills/nexload-sdk/SKILL.md && git commit -m "docs(skills): add seal skill

Consumer skill for @nexload-sdk/seal: keys, purpose, sealer and opener,
the Payload sealed-credentials field and key rotation, with references
and evals. The nexload-sdk router lists it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Docs site pages (`apps/docs`)

Mirror commit `7e528a9` (run `git show --stat 7e528a9` and read `git show 7e528a9 -- apps/docs/src apps/docs/scripts apps/docs/tests apps/docs/astro.config.mjs apps/docs/examples/tsconfig.json`
before starting). Family: `payload` (sidebar group "Payload CMS Extensions", next to Payment).

**Files:**
- Create: `apps/docs/src/content/docs/packages/seal/index.mdx`, `.../guides.mdx`, `.../api.mdx`,
  `.../optimization.mdx`, `.../agents.mdx`, `apps/docs/examples/seal.ts`
- Modify: `apps/docs/astro.config.mjs`, `apps/docs/src/content.config.ts`, `apps/docs/src/lib/package-catalog.ts`,
  `apps/docs/scripts/api-packages.mjs`, `apps/docs/scripts/generate-markdown.mjs`, `apps/docs/tests/bundles.test.mjs`,
  `apps/docs/tests/contracts.test.mjs`, `apps/docs/examples/tsconfig.json`,
  `apps/docs/src/content/docs/start/choose-a-package.mdx`, `apps/docs/src/content/docs/start/payload-packages.mdx`,
  `apps/docs/src/content/docs/agents/domain-skills.mdx`
- Regenerated (commit them): `apps/docs/.astro/collections/docs.schema.json`, `apps/docs/.astro/content-modules.mjs`,
  `apps/docs/public/**`, `apps/docs/src/generated/api-catalog.json`

- [ ] **Step 1: Wiring edits.**
  - `apps/docs/astro.config.mjs`: after `packageSidebar("Payment", "packages/payment"),` add
    `packageSidebar("Seal", "packages/seal"),`.
  - `apps/docs/src/content.config.ts`: in the package id enum, after `"payment",` add `"seal",`.
  - `apps/docs/src/lib/package-catalog.ts`: add `import seal from "../../../../packages/seal/package.json";` after
    the `payment` import, and after the `payment` catalog entry add:

```ts
  {
    id: "seal",
    label: "Seal",
    manifest: seal,
    family: "payload",
    sourcePath: "packages/seal",
    docsPath: "/packages/seal/",
    runtimes: ["Node.js", "Browser", "Payload CMS", "Payload Admin UI", "ESM"],
    skills: ["seal"],
    maturity: "stable",
    releaseStatus: "upcoming",
  },
```

  - `apps/docs/scripts/api-packages.mjs`: append after the `payment` entry:

```js
  {
    id: "seal",
    name: "@nexload-sdk/seal",
    entries: [
      { exportPath: "@nexload-sdk/seal", entry: "../../packages/seal/src/index.ts" },
      { exportPath: "@nexload-sdk/seal/open", entry: "../../packages/seal/src/open/index.ts" },
      { exportPath: "@nexload-sdk/seal/payload", entry: "../../packages/seal/src/payload/index.ts" },
      { exportPath: "@nexload-sdk/seal/payload/client", entry: "../../packages/seal/src/payload/client/index.ts" },
    ],
    sourcePath: "packages/seal",
  },
```

  - `apps/docs/scripts/generate-markdown.mjs`: in `familyOf`, change `id === "seo" || id === "payment"` to
    `id === "seo" || id === "payment" || id === "seal"`.
  - `apps/docs/tests/bundles.test.mjs`: same change in its `family` expression.
  - `apps/docs/tests/contracts.test.mjs`: in `packageRoutes`, after `payment: "payment",` add `seal: "seal",`.
  - `apps/docs/examples/tsconfig.json`: after the payment paths add:

```json
      "@nexload-sdk/seal": ["../../packages/seal/src/index.ts"],
      "@nexload-sdk/seal/open": ["../../packages/seal/src/open/index.ts"],
      "@nexload-sdk/seal/payload": ["../../packages/seal/src/payload/index.ts"],
```

  - `apps/docs/src/content/docs/start/choose-a-package.mdx`: in "Model and operate a CMS", after the payment row add
    `| Store provider credentials CMS cannot read: seal in the admin, open in the API | [\`@nexload-sdk/seal\`](/nexload-sdk/packages/seal/) |`
  - `apps/docs/src/content/docs/start/payload-packages.mdx`: after the Payment row add
    `| [Seal](/nexload-sdk/packages/seal/) | Sealed credentials: JWE sealer and opener with purpose and key rotation, plus a Payload sealed-credentials field. |`
  - `apps/docs/src/content/docs/agents/domain-skills.mdx`: after the "Payments" block add:

```markdown
### Sealed credentials (`@nexload-sdk/seal`)

- **`seal`** (`--skill seal`)
  - Keeps secrets unreadable by CMS: openssl X25519 keys, `createSealer` / `createOpener` with a purpose, key rotation and `sealedCredentialsField`.
```

- [ ] **Step 2: Create `apps/docs/examples/seal.ts`** (type-checked by `pnpm content:examples`).

```ts
import { createSealer, isSealError } from "@nexload-sdk/seal";
import { createOpener } from "@nexload-sdk/seal/open";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
import { z } from "zod";

// ============================================================================
// 1. CMS: seal with the public key only
// ============================================================================

const kavenegarCredentials = z.object({ apiKey: z.string().min(10), sender: z.string().optional() });

export const smsCredentials = sealedCredentialsField({
  publicKey: "<NEXLOAD_SEAL_PUBLIC_KEY>",
  purpose: "nexload:sms",
  schemas: { kavenegar: kavenegarCredentials },
  discriminatorField: "provider",
});

export const smsProviders = {
  slug: "sms-providers",
  hooks: { beforeChange: [smsCredentials.hooks.beforeChange], afterRead: [smsCredentials.hooks.afterRead] },
  fields: [{ name: "provider", type: "select" as const, required: true, options: ["kavenegar"] }, ...smsCredentials.fields],
};

export const sealer = createSealer({ publicKey: "<NEXLOAD_SEAL_PUBLIC_KEY>", purpose: "nexload:sms" });

// ============================================================================
// 2. API: open with the private keys (current first)
// ============================================================================

const opener = createOpener({
  privateKeys: ["<NEXLOAD_SEAL_PRIVATE_KEY>"],
  purpose: "nexload:sms",
  cacheTtlMs: 5 * 60_000,
});

export async function readCredentials(token: string): Promise<z.infer<typeof kavenegarCredentials> | undefined> {
  try {
    return kavenegarCredentials.parse(await opener.open(token));
  } catch (error) {
    if (isSealError(error) && error.code === "SEAL_KEY_UNKNOWN") return undefined;
    throw error;
  }
}
```

- [ ] **Step 3: Create `apps/docs/src/content/docs/packages/seal/index.mdx`.**

````mdx
---
title: "Overview & Quick Start"
description: "Seal JSON values to a project public key so only the API opens them; JWE with purpose binding, key rotation and a Payload sealed-credentials field."
sidebar:
  label: "Overview & Quick Start"
  order: 1
package: seal
topic: overview
---

import InstallTabs from "../../../../components/docs/InstallTabs.astro";
import PackageHero from "../../../../components/docs/PackageHero.astro";
import { packageByName } from "../../../../lib/package-catalog";

<PackageHero entry={packageByName("@nexload-sdk/seal")} eyebrow="Sealed credentials" />

`@nexload-sdk/seal` keeps secrets that CMS must store but never read. The admin browser and CMS seal with the project **public** key; only the API, which holds the **private** key, opens. The format is standard JWE compact (`ECDH-ES` + `A256GCM`, X25519) via `jose`. A `purpose` per consumer stops a value sealed for one package from opening in another.

## Entries

| Entry | Runtime | Purpose |
| --- | --- | --- |
| `@nexload-sdk/seal` | CMS, browser, API | `createSealer`, `SealError`, `isSealError` |
| `@nexload-sdk/seal/open` | API only | `createOpener` (with cache and rotation) |
| `@nexload-sdk/seal/payload` | Payload server | `sealedCredentialsField` |
| `@nexload-sdk/seal/payload/client` | Payload admin panel only | `SealedCredentialsField` |

## Installation

<InstallTabs packages="@nexload-sdk/seal" peers={["payload >=3.85.0 <4.0.0 (optional, ./payload only)", "zod >=4.2.0 <5.0.0 (optional, ./payload and ./payload/client)", "@payloadcms/ui >=3.85.0 <4.0.0 (optional, ./payload/client only)", "react ^19 (optional, ./payload/client only)"]} />

ESM only, Node `>=20.9.0`. Browsers that seal need WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+).

## Quick Start

### 1. Keys

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

Give CMS `NEXLOAD_SEAL_PUBLIC_KEY` (the public PEM). Give only API `NEXLOAD_SEAL_PRIVATE_KEY`. One pair per project.

### 2. Seal

```ts
import { createSealer } from "@nexload-sdk/seal";

const sealer = createSealer({ publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!, purpose: "nexload:sms" });
const token = await sealer.seal({ apiKey: "…" });
```

### 3. Open

```ts
import { createOpener } from "@nexload-sdk/seal/open";

const opener = createOpener({ privateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!], purpose: "nexload:sms" });
const value = await opener.open(token); // parse with your zod schema
```

## What it does not do

- **No key management:** no KMS, HSM or keygen CLI; `openssl` makes the keys.
- **No schemas:** it seals any JSON value; consumers validate.
- **No CMS decryption:** there is no mode where CMS can read a sealed value.
- **No logging and no env reads.**

## Next steps

[Production Guides & Recipes](./guides/)

[API Reference & Compatibility](./api/)

[Optimization](./optimization/)

[Agent usage](./agents/)
````

- [ ] **Step 4: Create `apps/docs/src/content/docs/packages/seal/guides.mdx`.** Frontmatter:

```yaml
---
title: "Production Guides & Recipes"
description: "Keys, sealing and opening, key rotation, the Payload sealed-credentials field and reading tokens server-side."
sidebar:
  label: "Production Guides & Recipes"
  order: 2
package: seal
topic: guides
---
```

  Body: copy these sections from `packages/seal/README.md` written in Task 7, keeping code blocks verbatim:
  `## Keys and environment`, `## Seal in CMS or the browser` (README "Seal (CMS, browser)"), `## Open in the API`,
  `## Key rotation`, `## Payload sealed-credentials field` (including the option table and "What the hooks do"),
  and a final `## Reading the token server-side` section:

````mdx
## Reading the token server-side

Every Payload read strips the sealed field, also with `overrideAccess`. Read it through the database adapter and pass it to the API:

```ts
const doc = await req.payload.db.findOne({ collection: "sms-providers", where: { id: { equals: id } }, req });
const token = (doc as { sealedCredentials?: string | null } | null)?.sealedCredentials ?? null;
```
````

  Before committing, check the `db.findOne` argument shape against
  `packages/seal/node_modules/payload/dist/database/types.d.ts` (`FindOneArgs`) and adjust the snippet if it
  differs.

- [ ] **Step 5: Create `apps/docs/src/content/docs/packages/seal/api.mdx`.**

````mdx
---
title: "API Reference & Compatibility"
description: "Public exports, runtime constraints and error codes."
sidebar:
  label: "API Reference & Compatibility"
  order: 3
package: seal
topic: api
---

import ApiInventory from "../../../../components/docs/ApiInventory.astro";

The inventory is generated from the package source exports across `.`, `./open`, `./payload` and `./payload/client`.

<ApiInventory packageId="seal" />

## Entrypoints and Runtime Constraints

- **Module format:** ESM only (`"type": "module"`), Node `>=20.9.0`.
- **`@nexload-sdk/seal`:** CMS, browser and API. Never imports `payload`, `zod`, React or `./open`.
- **`@nexload-sdk/seal/open`:** API only. Holds the private keys and the in-memory cache.
- **`@nexload-sdk/seal/payload`:** Payload server (`payload >=3.85.0 <4.0.0`, `zod >=4.2.0 <5.0.0`). Never imports `./open`.
- **`@nexload-sdk/seal/payload/client`:** Payload admin panel only (`@payloadcms/ui`, `react`, `zod`). Needs WebCrypto X25519.
- **Format:** JWE compact, protected header `{ alg: "ECDH-ES", enc: "A256GCM", kid, purpose }`; `kid` is the RFC 7638 thumbprint.

## Error Codes

| Code | Meaning |
| --- | --- |
| `SEAL_INVALID` | Malformed or tampered token, a value JSON cannot hold, or decrypted bytes that are not JSON. |
| `SEAL_KEY_INVALID` | Malformed PEM, not X25519, duplicate key, or pinned `kid` mismatch. |
| `SEAL_KEY_UNKNOWN` | No configured key has the token's `kid`. |
| `SEAL_PURPOSE_MISMATCH` | The token was sealed for another purpose. |

Messages are fixed texts; no message, `cause` or data holds plaintext. `isSealError(error)` and `instanceof SealError` work across entry points.
````

- [ ] **Step 6: Create `apps/docs/src/content/docs/packages/seal/optimization.mdx`** (the docs test needs
  `package: seal`, `topic: optimization`, a link containing `/main/packages/seal/README.md`, and at least 3 `##`
  sections).

```mdx
---
title: "seal — Optimization"
description: "Production choices for @nexload-sdk/seal."
sidebar:
  label: "Optimization"
  order: 4
package: seal
topic: optimization
---

## Opener cache

`createOpener` keeps opened values in API memory per token for `cacheTtlMs` (default 5 minutes), so a hot path does not run X25519 and AES-GCM on every call. A re-sealed value is a new token, so new credentials are never served from a stale entry. Set `cacheTtlMs: 0` when plaintext must not stay in memory.

## Create factories once

Create one sealer and one opener per purpose at module load. Key import runs once, on first use, and is memoized; creating a factory per request repeats it.

## Rotation without downtime

Put the new private key first and keep the old one in `privateKeys` until every stored value is re-sealed. Removing it early turns every old token into `SEAL_KEY_UNKNOWN`.

## Browser support

The admin panel seals in the browser with WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+). An older browser shows a sealing error and saves nothing; the Local API path seals on the server instead.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/seal.md) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/seal/SKILL.md).
```

- [ ] **Step 7: Create `apps/docs/src/content/docs/packages/seal/agents.mdx`.** The `text` block must be the exact
  `description` from `skills/seal/SKILL.md` (copy it after Task 8; the docs test checks the skill link and install
  command).

````mdx
---
title: "seal — Agent usage"
description: "Configure a coding agent for @nexload-sdk/seal."
sidebar:
  label: "Agent usage"
  order: 5
package: seal
topic: agents
---

## Install matching skills

### seal

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/seal/SKILL.md)

```text
<paste the exact description from skills/seal/SKILL.md>
```

```bash
npx skills add gecut/nexload-sdk --skill seal
```

The skill covers per-project X25519 keys, purpose binding, the sealer/opener split, the Payload sealed-credentials field, reading tokens through the database adapter and key rotation.

## Project AGENTS.md

```markdown
For @nexload-sdk/seal, load the seal skill. CMS and browser code import only @nexload-sdk/seal and @nexload-sdk/seal/payload*; only API code imports @nexload-sdk/seal/open. Check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/seal/llms.txt).

## Prompts

```text
Store each SMS provider's API key in my Payload sms-providers collection so CMS cannot read it, and open it in my API service. Use the seal skill.
```

```text
Rotate our NEXLOAD_SEAL key pair without breaking stored credentials, using the seal skill.
```
````

- [ ] **Step 8: Regenerate and build the docs site.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal build && pnpm -C apps/docs build
```

`build`'s `prebuild` runs `content:api:write`, `content:llms:write` and `content:examples`; `astro check` refreshes
`.astro/`. Expected: exits 0, `astro check` reports 0 errors. Then:

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C apps/docs test && pnpm -C apps/docs content:api && pnpm -C apps/docs content:llms
```

Expected: all docs tests pass; both `--check` scripts exit 0 (generated files are fresh).

- [ ] **Step 9: Review the generated diff.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git status --short apps/docs
```

Expected changes only: the files listed above, `apps/docs/.astro/collections/docs.schema.json`,
`apps/docs/.astro/content-modules.mjs`, `apps/docs/public/**` (new `packages/seal/*` plus updated `llms*.txt`,
`markdown-manifest.json`, `agents/domain-skills.md`, `start/*.md`) and `apps/docs/src/generated/api-catalog.json`.
Do not stage `apps/docs/dist` or any unrelated file.

- [ ] **Step 10: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add apps/docs/src apps/docs/scripts apps/docs/tests apps/docs/examples apps/docs/astro.config.mjs apps/docs/public apps/docs/.astro/collections/docs.schema.json apps/docs/.astro/content-modules.mjs && git commit -m "docs(site): add @nexload-sdk/seal package pages

Overview, guides, API reference, optimization and agent pages, a
type-checked example, and the catalog, sidebar, content schema, API
generator and test wiring for the new package. Regenerated API catalog
and Markdown bundles.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 10: Changeset

**Files:** Create `.changeset/seal-initial.md`.

- [ ] **Step 1: Create the file.**

```markdown
---
"@nexload-sdk/seal": minor
---

Add `@nexload-sdk/seal`: seal JSON values to a project public key so only the private-key holder can open them. JWE compact (`ECDH-ES` + `A256GCM`, X25519) via `jose`, with a `purpose` per consumer, RFC 7638 key ids and rotation across several private keys. Entry points: `createSealer` (`.`), `createOpener` with an in-memory cache (`./open`, API only), `sealedCredentialsField` (`./payload`) and the `SealedCredentialsField` admin component (`./payload/client`).

Requires Node `>=20.9.0`; browsers that seal need WebCrypto X25519. The Payload entries need `zod >=4.2.0 <5.0.0`.
```

- [ ] **Step 2: Verify.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm changeset status 2>&1 | grep -n "seal"
```

Expected: a line naming `@nexload-sdk/seal` with a minor bump.

- [ ] **Step 3: Commit.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && git add .changeset/seal-initial.md && git commit -m "chore(changeset): add @nexload-sdk/seal initial release

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 11: Final verification

**Files:** none, unless a check fails (then fix in the owning task's files and commit with `fix(seal): ...`).

- [ ] **Step 1: Package checks.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C packages/seal build && pnpm -C packages/seal lint && pnpm -C packages/seal test
```

Expected: `Build successful!`, lint exit 0, `node --test` with `fail 0`.

- [ ] **Step 2: No console, no logger import, no open path in CMS entries.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && ! grep -rn "console\." packages/seal/src && ! grep -rn "seal/open\|open/opener" packages/seal/src/index.ts packages/seal/src/seal packages/seal/src/payload && echo clean
```

Expected: `clean`.

- [ ] **Step 3: Docs site and skills.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm -C apps/docs build && pnpm -C apps/docs test && pnpm skills:check
```

Expected: all exit 0. `git status --short` must show no changes after the docs build (generated files were
committed in Task 9); if it does, regenerate and commit them with `docs(site): refresh generated seal content`.

- [ ] **Step 4: Workspace build is not broken.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && pnpm build
```

Expected: turbo reports all tasks successful.

- [ ] **Step 5: enola.**

```bash
cd /Users/mm25zamanian/Codes/nexload-sdk && enola --generate && enola check; echo "enola check exit: $?"
```

Exit codes: `0` clean, `1` regression under the repo policy, `2` error, `3` baseline not comparable. On `1`, fix layer,
cycle or coupling regressions this plan introduced (for example an import from `src/payload/**` or `src/index.ts`
into `src/open/**`) and re-run. Findings nothing enforced are reports: list them in your final report, say nothing
enforced them, and let the user decide. Do not revert work over them. Do not change `--fail-on`. On `3`, report it;
do not re-pin a baseline you did not pin.

- [ ] **Step 6: Final report.** Report: commits made (`git log --oneline -12`), test counts, the `enola check`
  exit code and any unenforced findings, and anything adapted from this plan (for example a `jose` signature that
  differed).
