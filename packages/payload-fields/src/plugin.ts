import type { Config, PayloadRequest, Plugin } from "payload";

import { createDateWalker, declareTimestamps, type JalaliDatesOptions, TIMESTAMPS } from "./date/jalali-dates.js";
import { t } from "./i18n/messages.js";
import { type BlockMap, normalizeMoneyFields } from "./internal/normalize-money.js";
import { formatSlug } from "./slug/format-slug.js";

export type SlugGeneratorInput = { sourceValue: string, currentSlug?: string };
export type SlugGeneratorContext = { req: PayloadRequest };
export type SlugGenerator = (input: SlugGeneratorInput, context: SlugGeneratorContext) => Promise<string>;
export type SlugGenerationAccess = (context: SlugGeneratorContext) => boolean | Promise<boolean>;
export type PayloadFieldsPluginOptions = {
  slugGenerators?: Record<string, SlugGenerator>
  generateSlugAccess?: SlugGenerationAccess
  /**
   * Gives every date of the config the Jalali input, cell and list filter: collections with their timestamps, globals and
   * shared blocks, also those of other plugins. Adds no field, column or index.
   */
  jalaliDates?: boolean | JalaliDatesOptions
};

function failure (
  code: string, message: string, status: number
): Response {
  return Response.json(
    { error: { code, message, }, }, { status, }
  );
}

function attachJalaliDates (config: Config, options: JalaliDatesOptions): Config {
  const walk = createDateWalker(options);

  return {
    ...config,
    ...(config.blocks ? { blocks: config.blocks.map(walk.block), } : {}),
    collections: (config.collections ?? []).map((collection) => ({
      ...collection,
      fields: collection.timestamps === false ? walk.fields(collection.fields) : walk.fields(declareTimestamps(collection), TIMESTAMPS),
    })),
    ...(config.globals ? { globals: config.globals.map((global) => ({ ...global, fields: walk.fields(global.fields, TIMESTAMPS), })), } : {}),
  };
}

export const PAYLOAD_FIELDS_PLUGIN_ORDER = 900;

export function payloadFieldsPlugin (options: PayloadFieldsPluginOptions = {}): Plugin {
  const { jalaliDates, } = options;
  const plugin: Plugin = (incoming) => {
    const config = jalaliDates ? attachJalaliDates(incoming, jalaliDates === true ? {} : jalaliDates) : incoming;
    const blockMap: BlockMap = new Map((config.blocks ?? []).map((block) => [block.slug, block]));

    return {
    ...config,
    collections: (config.collections ?? []).map((collection) => ({
      ...collection,
      hooks: {
        ...collection.hooks,
        beforeOperation: [
          ...(collection.hooks?.beforeOperation ?? []),
          ({ args, collection: colConfig }) => {
            if (args && "data" in args && args.data && colConfig?.fields) {
              const data = normalizeMoneyFields(colConfig.fields, args.data, blockMap);

              return data === args.data ? args : { ...args, data, };
            }

            return args;
          },
        ],
      },
    })),
    globals: (config.globals ?? []).map((global) => ({
      ...global,
      hooks: {
        ...global.hooks,
        beforeOperation: [
          ...(global.hooks?.beforeOperation ?? []),
          ({ args, global: globConfig }) => {
            if (args && "data" in args && args.data && globConfig?.fields) {
              const data = normalizeMoneyFields(globConfig.fields, args.data, blockMap);

              return data === args.data ? args : { ...args, data, };
            }

            return args;
          },
        ],
      },
    })),
    endpoints: [
      ...(config.endpoints ?? []),
      {
        path: "/payload-fields/generate-slug",
        method: "post" as const,
        handler: async (req: PayloadRequest) => {
          if (!req.user) return failure(
            "PAYLOAD_FIELDS_UNAUTHENTICATED", t(req.i18n?.language, "slug.unauthenticated"), 401
          );
          if (options.generateSlugAccess && !await options.generateSlugAccess({ req, })) return failure(
            "PAYLOAD_FIELDS_FORBIDDEN", t(req.i18n?.language, "slug.forbidden"), 403
          );
          let body: unknown;

          try {
            body = await req.json?.();
          } catch {
            return failure(
              "PAYLOAD_FIELDS_INVALID_INPUT", t(req.i18n?.language, "slug.invalidInput"), 400
            );
          }
          if (!body || typeof body !== "object" || Array.isArray(body)) return failure(
            "PAYLOAD_FIELDS_INVALID_INPUT", t(req.i18n?.language, "slug.invalidInput"), 400
          );
          const input = body as {
            generator?: unknown
            sourceValue?: unknown
            currentSlug?: unknown
          };

          if (
            typeof input.generator !== "string"
            || typeof input.sourceValue !== "string"
            || (input.currentSlug !== undefined && typeof input.currentSlug !== "string")
          ) return failure(
            "PAYLOAD_FIELDS_INVALID_INPUT", t(req.i18n?.language, "slug.invalidInput"), 400
          );
          const generator = options.slugGenerators && Object.prototype.hasOwnProperty.call(
            options.slugGenerators, input.generator
          )
            ? options.slugGenerators[input.generator]
            : undefined;

          if (!generator) return failure(
            "PAYLOAD_FIELDS_GENERATOR_NOT_FOUND", t(req.i18n?.language, "slug.notFound"), 404
          );
          try {
            const result = await generator(
              { sourceValue: input.sourceValue, currentSlug: input.currentSlug, }, { req, }
            );

            const slug = formatSlug(result);

            // An empty slug is as useless as none, and the text itself does not belong in a log.
            if (!slug) throw new Error("The slug generator returned a text without a letter or digit.");

            return Response.json({ slug, });
          } catch (err) {
            // This endpoint handles the failure by responding 500, so it logs it once here.
            req.payload.logger.error(
              {
                err,
                event: "payload_fields.slug.generation_failed",
                generator: input.generator,
                outcome: "failure",
              },
              "Slug generation failed"
            );

            return failure(
              "PAYLOAD_FIELDS_GENERATION_FAILED", t(req.i18n?.language, "slug.failed"), 500
            );
          }
        },
      }
    ],
  };
  };
  plugin.order = PAYLOAD_FIELDS_PLUGIN_ORDER;
  plugin.slug = "nexload-fields";

  return plugin;
}
