import { lexicalEditor } from "@payloadcms/richtext-lexical";

import type { CreateEditorOptions, EditorPreset, NativeEditorFeature } from "./types.js";

import { isEditorPreset } from "./define-editor-preset.js";
import { mergeDefinition } from "./definition/merge-definition.js";
import { validateDefinition } from "./definition/validate-definition.js";
import { PayloadEditorConfigError } from "./errors.js";
import { getBuiltInPreset } from "./presets/definitions.js";
import { createManagedFeatures } from "./registry/feature-registry.js";

function appendExtensions (
  managed: NativeEditorFeature[],
  extensions: readonly NativeEditorFeature[] | undefined
): NativeEditorFeature[] {
  if (extensions === undefined) return managed;
  if (!Array.isArray(extensions)) {
    throw new PayloadEditorConfigError(
      "PAYLOAD_EDITOR_INVALID_EXTENSION", "extendFeatures", "Expected extendFeatures to be an array of Payload feature providers."
    );
  }

  const keys = new Set(managed.map((feature) => feature.key));
  const result = [...managed];

  for (const [
    index,
    extension
  ] of extensions.entries()) {
    const path = `extendFeatures[${index}]`;

    if (
      typeof extension !== "object"
      || extension === null
      || typeof extension.key !== "string"
      || !extension.key.trim()
      || !("feature" in extension)
      || (typeof extension.feature !== "object" && typeof extension.feature !== "function")
      || extension.feature === null
    ) {
      throw new PayloadEditorConfigError(
        "PAYLOAD_EDITOR_INVALID_EXTENSION", path, `Expected a Payload feature provider with a non-empty key at ${path}.`
      );
    }
    if (keys.has(extension.key)) {
      throw new PayloadEditorConfigError(
        "PAYLOAD_EDITOR_DUPLICATE_FEATURE", path, `Duplicate Payload feature key: ${extension.key}.`, "Disable the managed feature before adding a native replacement."
      );
    }
    keys.add(extension.key);
    result.push(extension);
  }

  return result;
}

export function createEditor (options: CreateEditorOptions): ReturnType<typeof lexicalEditor> {
  // A preset key without a value is a failed lookup. The features alone would hide it.
  if (typeof options === "object" && options !== null && "preset" in options && options.preset === undefined) {
    throw new PayloadEditorConfigError(
      "PAYLOAD_EDITOR_DEFINITION_REQUIRED", "preset", "The preset is undefined.", "Check the name in the lookup of the preset, or leave the key out to use only features."
    );
  }
  if (typeof options !== "object" || options === null || (options.preset === undefined && options.features === undefined)) {
    throw new PayloadEditorConfigError(
      "PAYLOAD_EDITOR_DEFINITION_REQUIRED", "options", "An explicit preset or features definition is required."
    );
  }
  let preset: EditorPreset | undefined;

  if (typeof options.preset === "string") {
    preset = getBuiltInPreset(options.preset);
    if (!preset) {
      throw new PayloadEditorConfigError(
        "PAYLOAD_EDITOR_UNKNOWN_PRESET", "preset", `Unknown editor preset: ${options.preset}.`
      );
    }
  } else if (options.preset !== undefined) {
    if (!isEditorPreset(options.preset)) {
      throw new PayloadEditorConfigError(
        "PAYLOAD_EDITOR_UNKNOWN_PRESET", "preset", "Expected a built-in preset name or a preset created by defineEditorPreset. An object of another major version of this package is not accepted."
      );
    }
    // Another copy of the package may know features that this one does not.
    validateDefinition(
      options.preset.features, "preset.features"
    );
    preset = options.preset;
  }

  if (options.features !== undefined) validateDefinition(options.features);
  const features = mergeDefinition(
    preset?.features, options.features
  );
  const providers = appendExtensions(
    createManagedFeatures(features), options.extendFeatures
  );

  const provider = lexicalEditor({ admin: options.admin, features: providers, lexical: options.lexical, });
  const { translations } = options;

  if (translations === undefined) return provider;

  // The editor writes its own words into the config while it resolves. Payload merges `i18n` of the adapter after that.
  return async (args) => ({ ...await provider(args), i18n: translations, });
}
