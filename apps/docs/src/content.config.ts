import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

type DocsCollection = ReturnType<typeof defineCollection>;

export const collections: { docs: DocsCollection } = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        package: z
          .enum([
            "logger",
            "persian",
            "healthcheck",
            "healthcheck-node",
            "healthcheck-bun",
            "healthcheck-next",
            "healthcheck-prometheus",
            "healthcheck-otel",
            "healthcheck-payload",
            "payload-fields",
            "payload-hooks",
            "payload-preset",
            "payload-revalidate",
            "seo",
            "payload-editor",
            "payload-operations",
            "payload-schema",
            "payment",
            "seal",
            "sms",
            "typescript-config",
            "eslint-config",
          ])
          .optional(),
        topic: z
          .enum([
            "overview",
            "installation",
            "quick-start",
            "concepts",
            "guides",
            "optimization",
            "playground",
            "api",
            "examples",
            "troubleshooting",
            "migration",
            "compatibility",
            "ecosystem",
            "agents",
            "community",
          ])
          .optional(),
      }),
    }),
  }),
};
