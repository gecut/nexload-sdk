/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */

export type SavedFilter = { label: string; kind: "status"; status: "failed" | "queued" } | { label: string; kind: "today" };
