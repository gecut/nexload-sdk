import { createRevalidator, type Revalidator } from "@nexload-sdk/payload-revalidate";

// `next build` of the CMS loads this file too, and needs no secret or URL.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const secret = process.env.WEB_REVALIDATION_SECRET;

if (!secret && !isBuild) throw new Error("WEB_REVALIDATION_SECRET is required");

// Next.js gives `instrumentation.ts` a copy of this file of its own. Both copies use one sender, so a `flush()` there waits
// for the changes that the routes saved.
const shared = globalThis as { revalidator?: Revalidator };

export const revalidator = (shared.revalidator ??= createRevalidator({
  enabled: !isBuild,
  url: process.env.WEB_URL,
  secret,
}));
