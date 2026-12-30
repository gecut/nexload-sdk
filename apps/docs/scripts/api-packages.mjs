export const apiPackages = [
  {
    id: "logger",
    name: "@nexload-sdk/logger",
    entries: [
      {
        exportPath: "@nexload-sdk/logger",
        entry: "../../packages/logger/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/logger/testing",
        entry: "../../packages/logger/src/testing.ts",
      },
    ],
    sourcePath: "packages/logger",
  },
  {
    id: "persian", name: "@nexload-sdk/persian",
    entries: [
      { exportPath: "@nexload-sdk/persian", entry: "../../packages/persian/src/index.ts" },
      { exportPath: "@nexload-sdk/persian/digits", entry: "../../packages/persian/src/digits/index.ts" },
      { exportPath: "@nexload-sdk/persian/text", entry: "../../packages/persian/src/text/index.ts" },
      { exportPath: "@nexload-sdk/persian/mobile", entry: "../../packages/persian/src/mobile/index.ts" },
      { exportPath: "@nexload-sdk/persian/identity", entry: "../../packages/persian/src/identity/index.ts" },
      { exportPath: "@nexload-sdk/persian/bank", entry: "../../packages/persian/src/bank/index.ts" },
      { exportPath: "@nexload-sdk/persian/money", entry: "../../packages/persian/src/money/index.ts" },
      { exportPath: "@nexload-sdk/persian/date", entry: "../../packages/persian/src/date/index.ts" },
      { exportPath: "@nexload-sdk/persian/relative", entry: "../../packages/persian/src/relative/index.ts" },
      { exportPath: "@nexload-sdk/persian/geo", entry: "../../packages/persian/src/geo/index.ts" },
      { exportPath: "@nexload-sdk/persian/zod", entry: "../../packages/persian/src/zod/index.ts" },
    ],
    sourcePath: "packages/persian",
  },
  {
    id: "healthcheck",
    name: "@nexload-sdk/healthcheck",
    entries: [
      {
        exportPath: "@nexload-sdk/healthcheck",
        entry: "../../packages/healthcheck/core/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/healthcheck/http",
        entry: "../../packages/healthcheck/core/src/http.ts",
      },
    ],
    sourcePath: "packages/healthcheck/core",
  },
  {
    id: "healthcheck-node",
    name: "@nexload-sdk/healthcheck-node",
    entry: "../../packages/healthcheck/node/src/index.ts",
    sourcePath: "packages/healthcheck/node",
  },
  {
    id: "healthcheck-bun",
    name: "@nexload-sdk/healthcheck-bun",
    entry: "../../packages/healthcheck/bun/src/index.ts",
    sourcePath: "packages/healthcheck/bun",
  },
  {
    id: "healthcheck-next",
    name: "@nexload-sdk/healthcheck-next",
    entry: "../../packages/healthcheck/next/src/index.ts",
    sourcePath: "packages/healthcheck/next",
  },
  {
    id: "healthcheck-prometheus",
    name: "@nexload-sdk/healthcheck-prometheus",
    entry: "../../packages/healthcheck/prometheus/src/index.ts",
    sourcePath: "packages/healthcheck/prometheus",
  },
  {
    id: "healthcheck-otel",
    name: "@nexload-sdk/healthcheck-otel",
    entry: "../../packages/healthcheck/otel/src/index.ts",
    sourcePath: "packages/healthcheck/otel",
  },
  {
    id: "healthcheck-payload",
    name: "@nexload-sdk/healthcheck-payload",
    entry: "../../packages/healthcheck/payload/src/index.ts",
    sourcePath: "packages/healthcheck/payload",
  },
  {
    id: "payload-fields",
    name: "@nexload-sdk/payload-fields",
    entries: [
      {
        exportPath: "@nexload-sdk/payload-fields",
        entry: "../../packages/payload-fields/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-fields/slug",
        entry: "../../packages/payload-fields/src/slug/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-fields/date",
        entry: "../../packages/payload-fields/src/date/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-fields/money",
        entry: "../../packages/payload-fields/src/money/index.ts",
      },
      { exportPath: "@nexload-sdk/payload-fields/admin/formatted-cell", entry: "../../packages/payload-fields/src/admin/formatted-cell.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/jalali-date-cell", entry: "../../packages/payload-fields/src/admin/jalali-date-cell.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/jalali-date-field", entry: "../../packages/payload-fields/src/admin/jalali-date-field.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/jalali-date-filter", entry: "../../packages/payload-fields/src/admin/jalali-date-filter.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/money-cell", entry: "../../packages/payload-fields/src/admin/money-cell.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/money-field", entry: "../../packages/payload-fields/src/admin/money-field.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/money-filter", entry: "../../packages/payload-fields/src/admin/money-filter.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/slug-field", entry: "../../packages/payload-fields/src/admin/slug-field.tsx" },
      { exportPath: "@nexload-sdk/payload-fields/admin/validated-text-field", entry: "../../packages/payload-fields/src/admin/validated-text-field.tsx" },
      {
        exportPath: "@nexload-sdk/payload-fields/schema",
        entry: "../../packages/payload-fields/src/schema/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-fields/search",
        entry: "../../packages/payload-fields/src/search/index.ts",
      },
    ],
    sourcePath: "packages/payload-fields",
  },
  {
    id: "payload-hooks",
    name: "@nexload-sdk/payload-hooks",
    entry: "../../packages/payload-hooks/src/index.ts",
    sourcePath: "packages/payload-hooks",
  },
  {
    id: "payload-preset",
    name: "@nexload-sdk/payload-preset",
    entry: "../../packages/payload-preset/src/index.ts",
    sourcePath: "packages/payload-preset",
  },
  {
    id: "payload-revalidate",
    name: "@nexload-sdk/payload-revalidate",
    entries: [
      {
        exportPath: "@nexload-sdk/payload-revalidate",
        entry: "../../packages/payload-revalidate/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-revalidate/next",
        entry: "../../packages/payload-revalidate/src/next/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-revalidate/testing",
        entry: "../../packages/payload-revalidate/src/testing.ts",
      },
    ],
    sourcePath: "packages/payload-revalidate",
  },
  {
    id: "seo",
    name: "@nexload-sdk/seo",
    entries: [
      {
        exportPath: "@nexload-sdk/seo",
        entry: "../../packages/seo/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/seo/next",
        entry: "../../packages/seo/src/next/index.ts",
      },
      {
        exportPath: "@nexload-sdk/seo/payload",
        entry: "../../packages/seo/src/payload/index.ts",
      },
    ],
    sourcePath: "packages/seo",
  },
  {
    id: "payload-editor",
    name: "@nexload-sdk/payload-editor",
    entry: "../../packages/payload-editor/src/index.ts",
    sourcePath: "packages/payload-editor",
  },
  {
    id: "payload-schema",
    name: "@nexload-sdk/payload-schema",
    entries: [
      {
        exportPath: "@nexload-sdk/payload-schema",
        entry: "../../packages/payload-schema/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-schema/payload",
        entry: "../../packages/payload-schema/src/payload/index.ts",
      },
    ],
    sourcePath: "packages/payload-schema",
  },
  {
    id: "payload-operations",
    name: "@nexload-sdk/payload-operations",
    entries: [
      {
        exportPath: "@nexload-sdk/payload-operations",
        entry: "../../packages/payload-operations/src/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/contract",
        entry: "../../packages/payload-operations/src/contract/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/client",
        entry: "../../packages/payload-operations/src/client/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/cms",
        entry: "../../packages/payload-operations/src/cms/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/errors",
        entry: "../../packages/payload-operations/src/errors/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/plugins/timeout",
        entry: "../../packages/payload-operations/src/plugins/timeout/index.ts",
      },
      {
        exportPath: "@nexload-sdk/payload-operations/server",
        entry: "../../packages/payload-operations/src/server/index.ts",
      },
    ],
    sourcePath: "packages/payload-operations",
  },
  {
    id: "payment",
    name: "@nexload-sdk/payment",
    entries: [
      { exportPath: "@nexload-sdk/payment", entry: "../../packages/payment/src/index.ts" },
      { exportPath: "@nexload-sdk/payment/payload", entry: "../../packages/payment/src/payload/index.ts" },
      { exportPath: "@nexload-sdk/payment/payload/client", entry: "../../packages/payment/src/payload/client/index.ts" },
      { exportPath: "@nexload-sdk/payment/server", entry: "../../packages/payment/src/server/index.ts" },
      { exportPath: "@nexload-sdk/payment/server/adapters", entry: "../../packages/payment/src/server/adapters/index.ts" },
      { exportPath: "@nexload-sdk/payment/testing", entry: "../../packages/payment/src/testing/index.ts" },
    ],
    sourcePath: "packages/payment",
  },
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
  {
    id: "sms",
    name: "@nexload-sdk/sms",
    entries: [
      { exportPath: "@nexload-sdk/sms", entry: "../../packages/sms/src/index.ts" },
      { exportPath: "@nexload-sdk/sms/payload", entry: "../../packages/sms/src/payload/index.ts" },
      { exportPath: "@nexload-sdk/sms/payload/client", entry: "../../packages/sms/src/payload/client/index.ts" },
      { exportPath: "@nexload-sdk/sms/server", entry: "../../packages/sms/src/server/index.ts" },
      { exportPath: "@nexload-sdk/sms/server/adapters", entry: "../../packages/sms/src/server/adapters/index.ts" },
      { exportPath: "@nexload-sdk/sms/testing", entry: "../../packages/sms/src/testing/index.ts" },
    ],
    sourcePath: "packages/sms",
  },
];
