import type { PayloadDataField } from "../core/types.js";
import type { FieldSeed } from "../internal/field-definition.js";

import { isPayloadSchemaError, PayloadSchemaError } from "../core/errors.js";
import { errorName } from "../internal/canonical-parse.js";
import { cloneConfig } from "../internal/clone.js";
import { dataFieldTypes } from "../internal/data-field-types.js";
import { canonicalGuard } from "./canonical-guard.js";
import { appendCanonicalHook, canonicalHook } from "./canonical-hook.js";
import { canonicalValidate } from "./canonical-validate.js";

export function compileField (
  seed: FieldSeed,
  name: string,
  entity: string,
  fieldPath: string,
  operation: "all" | "field" | "pick"
): PayloadDataField {
  try {
    const extras = cloneConfig(seed.payloadExtras);
    const core = cloneConfig(seed.payloadCore);
    const compiled = Object.create(Object.prototype) as Record<string, unknown>;
    const extraDescriptors = Object.getOwnPropertyDescriptors(extras);
    const hooksDescriptor = extraDescriptors.hooks;
    const ownValidateDescriptor = extraDescriptors.validate;
    delete extraDescriptors.hooks;
    if (seed.runtimeSchema) delete extraDescriptors.validate;
    Object.defineProperties(
      compiled, extraDescriptors
    );
    Object.defineProperties(
      compiled, Object.getOwnPropertyDescriptors(core)
    );
    Object.defineProperties(
      compiled, {
        name: { configurable: true, enumerable: true, value: name, writable: true, },
        type: { configurable: true, enumerable: true, value: seed.payloadType, writable: true, },
      }
    );
    if (seed.children) {
      compiled.fields = seed.children.map(([
        childName,
        child
      ]) => compileField(
        child, childName, entity, `${fieldPath}.${childName}`, operation
      ));
    }
    if (seed.blocks) {
      compiled.blocks = seed.blocks.map((block) => {
        const blockExtras = cloneConfig(block.payloadExtras);
        const compiledBlock = Object.create(Object.prototype) as Record<string, unknown>;
        Object.defineProperties(
          compiledBlock, Object.getOwnPropertyDescriptors(blockExtras)
        );
        compiledBlock.slug = block.slug;
        compiledBlock.fields = block.children.map(([
          childName,
          child
        ]) => compileField(
          child, childName, entity, `${fieldPath}.${block.slug}.${childName}`, operation
        ));

        return compiledBlock;
      });
    }
    if (seed.runtimeSchema) {
      const withCanonicalHooks = (hooks: unknown): Record<string, unknown> => appendCanonicalHook(
        appendCanonicalHook(
          hooks, "beforeValidate", canonicalHook(
            seed, entity, fieldPath
          )
        ), "beforeChange", canonicalGuard(
          seed, entity, fieldPath
        )
      );

      Object.defineProperty(
        compiled, "validate", {
          configurable: true,
          enumerable: true,
          value: canonicalValidate(
            seed, entity, fieldPath, ownValidateDescriptor
          ),
          writable: true,
        }
      );
      if (hooksDescriptor && !("value" in hooksDescriptor)) {
        Object.defineProperty(
          compiled, "hooks", {
            ...hooksDescriptor,
            get (this: unknown) {
              return withCanonicalHooks(hooksDescriptor.get?.call(this));
            },
          }
        );
      } else {
        Object.defineProperty(
          compiled, "hooks", {
            configurable: true,
            enumerable: true,
            value: withCanonicalHooks(hooksDescriptor?.value),
            writable: true,
          }
        );
      }
    } else if (hooksDescriptor) {
      Object.defineProperty(
        compiled, "hooks", hooksDescriptor
      );
    }
    if (!dataFieldTypes.has(seed.payloadType)) {
      throw new PayloadSchemaError(
        "INVALID_PAYLOAD_FIELD", {
          phase: "payload-compilation",
          message: `Field "${fieldPath}" does not compile to a data-affecting Payload field.`,
          data: { entity, fieldPath, fieldKind: seed.kind, reason: `unsupported type ${seed.payloadType}`, },
        }
      );
    }

    return compiled as unknown as PayloadDataField;
  } catch (error) {
    if (isPayloadSchemaError(error)) throw error;
    throw new PayloadSchemaError(
      "PAYLOAD_COMPILATION_FAILED", {
        phase: "payload-compilation",
        message: `Failed to compile Payload field "${fieldPath}".`,
        data: {
          entity, fieldPath, fieldKind: seed.kind, operation, causeName: errorName(error),
        },
        cause: error,
      }
    );
  }
}
