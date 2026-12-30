import type {
  DefineEditorPresetOptions,
  EditorFeatureConfig,
  EditorPreset
} from "./types.js";

import { validateDefinition } from "./definition/validate-definition.js";

/**
 * Every copy of this package in one process shares this key, so a preset of a second installed copy is recognised.
 * The number after `@` is the format version. Raise it when an older copy cannot read the preset.
 */
const presetBrand = Symbol.for("@nexload-sdk/payload-editor/preset@1");

function snapshotFeatures (features: Readonly<EditorFeatureConfig>): EditorFeatureConfig {
  const snapshot = Object.fromEntries(Object.entries(features).map(([
    key,
    value
  ]) => {
    if (value && typeof value === "object") {
      const options = Object.fromEntries(Object.entries(value).map(([
        optionKey,
        optionValue
      ]) => [
        optionKey,
        Array.isArray(optionValue) ? Object.freeze([...optionValue]) : optionValue
      ]));

      return [
        key,
        Object.freeze(options)
      ];
    }

    return [
      key,
      value
    ];
  }));

  return Object.freeze(snapshot);
}

export function defineEditorPreset (options: DefineEditorPresetOptions): EditorPreset {
  if (typeof options !== "object" || options === null) validateDefinition(undefined);
  validateDefinition(options.features);
  const preset = { features: snapshotFeatures(options.features), };
  Object.defineProperty(
    preset, presetBrand, { value: true, }
  );

  return Object.freeze(preset) as EditorPreset;
}

export function isEditorPreset (value: unknown): value is EditorPreset {
  return typeof value === "object" && value !== null && Object.hasOwn(
    value, presetBrand
  );
}
