import type { Redirect } from "./types.js";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c] as string);
}

export function buildRedirectForm(redirect: Redirect): string {
  if (redirect.method === "GET") return "";

  const inputs = Object.entries(redirect.fields)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join("");

  return (
    `<form method="post" action="${escapeHtml(redirect.url)}" id="nexload-payment-redirect">${inputs}</form>` +
    `<script>document.getElementById('nexload-payment-redirect').submit()</script>`
  );
}
