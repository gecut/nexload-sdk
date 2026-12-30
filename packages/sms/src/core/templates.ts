import type * as z from "zod";

import type { AnySmsAdapterDescriptor, SmsTemplateShape } from "../adapter/types.js";

import { SmsError } from "./errors.js";

/** One template as written in code: token names, which are optional, privacy, and the per-provider mapping. */
export type SmsTemplateDefinition<D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[]> = {
  tokens: readonly string[];
  /** Tokens that may be left out. Kavenegar omits them; Melipayamak sends `""` in their slot. */
  optional?: readonly string[];
  /** Tokens hidden from reads and cleared after the send (OTP). */
  sensitive?: boolean;
  /**
   * How long a queued message stays worth sending, in ms (positive integer). Past it the message fails with `EXPIRED`
   * and is never sent. Default: 10 minutes for a `sensitive` template, none otherwise.
   */
  ttlMs?: number;
  /** Mapping per provider type, validated by that descriptor's `mapping` schema. A missing type blocks activating it. */
  providers: { [K in D[number] as K["type"]]?: z.input<K["mapping"]> };
};

export type ResolvedSmsTemplate = SmsTemplateShape & { sensitive: boolean; /** Effective time to live in ms, `null` for none. */ ttlMs: number | null; providers: Readonly<Record<string, unknown>> };

export type SmsTemplates<
  D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[],
  Defs extends Record<string, SmsTemplateDefinition<D>> = Record<string, SmsTemplateDefinition<D>>,
> = Readonly<{
  descriptors: D;
  definitions: Defs;
  names: readonly (keyof Defs & string)[];
  get(name: string): ResolvedSmsTemplate | undefined;
  /** Names of templates that have no mapping for provider `type`. */
  unmappedFor(type: string): string[];
}>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any template set, whatever its definitions
export type AnySmsTemplates = SmsTemplates<readonly AnySmsAdapterDescriptor[], any>;

/**
 * Register the project's templates module to type `enqueueSms`:
 * `declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by the host through declaration merging
export interface SmsRegister {}

export type RegisteredSmsTemplates = SmsRegister extends { templates: infer T extends AnySmsTemplates } ? T : AnySmsTemplates;

type DefsOf<T> = T extends { definitions: infer Defs } ? Defs : never;
type TokenNames<Def> = Def extends { tokens: readonly (infer K)[] } ? K & string : never;
type OptionalNames<Def> = Def extends { optional: readonly (infer O)[] } ? O & string : never;

export type SmsTokens<Def> = { [K in Exclude<TokenNames<Def>, OptionalNames<Def>>]: string } & { [K in OptionalNames<Def>]?: string };

type LooseSmsMessageInput = { template: string; to: string; tokens: Readonly<Record<string, string>> };

/** What `enqueueSms` and `sendNow` take: a template name, a receptor and that template's tokens. */
export type SmsMessageInput<T extends AnySmsTemplates = RegisteredSmsTemplates> = string extends keyof DefsOf<T>
  ? LooseSmsMessageInput
  : { [N in keyof DefsOf<T> & string]: { template: N; to: string; tokens: SmsTokens<DefsOf<T>[N]> } }[keyof DefsOf<T> & string];

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const TOKEN_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

/** Time to live of a sensitive template without `ttlMs`: an OTP older than this is no use to the user. */
export const DEFAULT_SENSITIVE_TTL_MS = 600_000;

function resolveTemplate(name: string, def: SmsTemplateDefinition, byType: ReadonlyMap<string, AnySmsAdapterDescriptor>): ResolvedSmsTemplate {
  const fail: (reason: string) => never = (reason) => {
    throw new TypeError(`defineSmsTemplates: template "${name}" ${reason}`);
  };

  if (!NAME_PATTERN.test(name)) fail("must be kebab-case");
  if (def.ttlMs !== undefined && !(typeof def.ttlMs === "number" && Number.isSafeInteger(def.ttlMs) && def.ttlMs > 0)) fail("has an invalid ttlMs (a positive integer in milliseconds)");

  const raw: Partial<SmsTemplateDefinition> = def;
  const tokens = [...(raw.tokens ?? [])];
  const optional = [...(raw.optional ?? [])];

  if (tokens.length === 0) fail("needs at least one token");
  if (new Set(tokens).size !== tokens.length) fail("repeats a token");
  for (const token of tokens) if (!TOKEN_PATTERN.test(token)) fail(`has an invalid token name "${token}"`);
  for (const token of optional) if (!tokens.includes(token)) fail(`marks "${token}" optional but does not declare it`);

  const shape: SmsTemplateShape = { name, tokens: Object.freeze(tokens), optional: Object.freeze(optional) };
  const providers: Record<string, unknown> = {};

  for (const [type, entry] of Object.entries(raw.providers ?? {})) {
    const descriptor = byType.get(type);

    if (!descriptor) fail(`maps unknown provider type "${type}"`);

    const parsed = descriptor.mapping.safeParse(entry);

    if (!parsed.success) fail(`has an invalid ${type} mapping`);

    const problem = descriptor.checkTemplate?.(shape, parsed.data);

    if (problem !== undefined) fail(`does not fit ${type}: ${problem}`);
    providers[type] = parsed.data;
  }

  const sensitive = def.sensitive === true;

  return Object.freeze({ ...shape, sensitive, ttlMs: def.ttlMs ?? (sensitive ? DEFAULT_SENSITIVE_TTL_MS : null), providers: Object.freeze(providers) });
}

/**
 * Defines the project's templates once, in a module both CMS and API import. Every mapping is validated against its
 * descriptor here, so a typo fails at startup. Import descriptors only, never adapter implementations.
 */
export function defineSmsTemplates<const D extends readonly AnySmsAdapterDescriptor[], const Defs extends Record<string, SmsTemplateDefinition<D>>>(
  descriptors: D,
  definitions: Defs,
): SmsTemplates<D, Defs> {
  const byType = new Map<string, AnySmsAdapterDescriptor>();

  for (const descriptor of descriptors) {
    if (byType.has(descriptor.type)) throw new TypeError(`defineSmsTemplates: duplicate provider type "${descriptor.type}"`);
    byType.set(descriptor.type, descriptor);
  }

  const resolved = new Map<string, ResolvedSmsTemplate>();

  for (const [name, def] of Object.entries(definitions)) resolved.set(name, resolveTemplate(name, def as SmsTemplateDefinition, byType));

  return Object.freeze({
    descriptors,
    definitions,
    names: Object.freeze([...resolved.keys()]) as readonly (keyof Defs & string)[],
    get: (name: string) => resolved.get(name),
    unmappedFor: (type: string) => [...resolved.values()].filter((template) => !Object.hasOwn(template.providers, type)).map((template) => template.name),
  });
}

// Control and zero-width characters (ZWSP, ZWNJ, ZWJ, direction marks, BOM): providers drop them, so alone they make a blank token.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is matched
const INVISIBLE = /[\u0000-\u001F\u007F\u200B-\u200F\uFEFF]/g;

function tokenText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);

  return undefined;
}

/**
 * Checks tokens against a template and returns every template token as a string; an absent optional token is `""`.
 * Throws `SmsError("INVALID_TOKENS", { template, missing, unknown })`. Values are never part of the error.
 */
export function checkTokens(template: SmsTemplateShape, input: unknown): Record<string, string> {
  const source = input !== null && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const unknown = Object.keys(source).filter((key) => !template.tokens.includes(key));
  const missing: string[] = [];
  const tokens: Record<string, string> = {};

  for (const name of template.tokens) {
    const value = source[name];
    const text = tokenText(value);

    if (text !== undefined && text.replace(INVISIBLE, "").trim() !== "") tokens[name] = text;
    else if (template.optional.includes(name) && (value === undefined || value === null || text !== undefined)) tokens[name] = "";
    else missing.push(name);
  }

  if (missing.length > 0 || unknown.length > 0) throw new SmsError("INVALID_TOKENS", { template: template.name, missing, unknown });

  return tokens;
}

/** The tokens with every value replaced by `"[redacted]"`, for logs of sensitive templates. */
export function redactTokens(tokens: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.keys(tokens).map((name) => [name, "[redacted]"]));
}
