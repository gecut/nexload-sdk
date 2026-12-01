import type { SeoRoute, SeoSettingsDoc } from "../../../../dist/index.js";

export function getCmsUrl(): string {
  const cmsUrl = process.env.CMS_URL;
  if (!cmsUrl) {
    throw new Error("CMS_URL environment variable is required");
  }
  return cmsUrl;
}

export function getSiteUrl(): string {
  return process.env.SITE_URL ?? "http://localhost:3000";
}

export async function getSeoRoute(path: string): Promise<SeoRoute> {
  const res = await fetch(`${getCmsUrl()}/seo/route?path=${encodeURIComponent(path)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch SEO route for ${path}: ${res.status}`);
  }
  return (await res.json()) as SeoRoute;
}

export async function getSeoSettings(): Promise<SeoSettingsDoc> {
  const res = await fetch(`${getCmsUrl()}/seo/settings`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch SEO settings: ${res.status}`);
  }
  return (await res.json()) as SeoSettingsDoc;
}
