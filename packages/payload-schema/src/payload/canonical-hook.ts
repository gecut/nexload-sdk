import type { FieldHook, FieldHookArgs } from "payload";

import type { FieldSeed } from "../internal/field-definition.js";

import { parseCanonical } from "../internal/canonical-parse.js";
import { cloneConfig } from "../internal/clone.js";
import { fieldError, issuesMessage } from "./canonical-issues.js";

/**
 * With `locale: "all"` a localized field holds one value for each locale. Any other value gives `undefined`.
 * A key that is no locale is left out, because Payload neither validates nor stores it.
 */
export function localeValues ({ field, req, value, }: FieldHookArgs): Array<[locale: string, value: unknown]> | undefined {
  if (req.locale !== "all" || !("localized" in field) || !field.localized) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { localization, } = req.payload.config;

  if (!localization) return undefined;
  const entries = Object.entries(value);
  const known = entries.filter(([locale]) => localization.localeCodes.includes(locale));

  return known.length > 0 || entries.length === 0 ? known : undefined;
}

/**
 * Normalizes a value that fits its canonical schema and leaves a wrong one as it is, for `validate` to report.
 * Payload replaces a group that is not an object with `{}` after this hook, so this hook refuses it.
 */
export function canonicalHook (
  seed: FieldSeed, entity: string, fieldPath: string
): FieldHook {
  return (args) => {
    const normalize = (
      value: unknown, locale?: string
    ): unknown => {
      if (value === undefined || value === null || !seed.runtimeSchema) return value;
      if (typeof value === "string" && seed.isEmpty?.(value)) return null;
      const result = parseCanonical(
        seed.runtimeSchema, value, { entity, fieldPath, fieldKind: seed.kind, }
      );

      if (result.success) return result.data;
      if (seed.payloadType === "group" && (typeof value !== "object" || Array.isArray(value))) {
        throw fieldError(
          args, [{ locale, message: issuesMessage(result.error), }]
        );
      }

      return value;
    };
    const values = localeValues(args);

    return values
      ? {
        ...args.value as object,
        ...Object.fromEntries(values.map(([
          locale,
          value
        ]) => [
          locale,
          normalize(
            value, locale
          )
        ])),
      }
      : normalize(args.value);
  };
}

export function appendCanonicalHook (
  value: unknown, name: "beforeChange" | "beforeValidate", hook: FieldHook
): Record<string, unknown> {
  const hooks = value && typeof value === "object"
    ? cloneConfig(value as Record<string, unknown>)
    : {};
  const descriptor = Object.getOwnPropertyDescriptor(
    hooks, name
  );

  if (descriptor && !("value" in descriptor)) {
    Object.defineProperty(
      hooks, name, {
        ...descriptor,
        get: descriptor.get
          ? function (this: unknown) {
            const consumerHooks = descriptor.get?.call(this);

            return [
              ...(Array.isArray(consumerHooks) ? consumerHooks : []),
              hook
            ];
          }
          : () => [hook],
      }
    );

    return hooks;
  }
  const consumerHooks = descriptor && "value" in descriptor && Array.isArray(descriptor.value)
    ? descriptor.value
    : [];
  Object.defineProperty(
    hooks, name, {
      configurable: true,
      enumerable: true,
      value: [
        ...consumerHooks,
        hook
      ],
      writable: true,
    }
  );

  return hooks;
}
