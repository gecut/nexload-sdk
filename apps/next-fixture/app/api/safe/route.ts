import { safe } from "@nexload-sdk/payload-operations";
import { notFound, redirect } from "next/navigation";
import type { NextRequest } from "next/server";

async function leave(to: string | null): Promise<never> {
  if (to === "missing") notFound();
  if (to === "moved") redirect("/blog");

  throw new Error("This address is unknown");
}

/** Answers with JSON only if `safe()` returns. The errors of Next.js have to pass through it. */
export async function GET(request: NextRequest) {
  const [error, , isDefined] = await safe(leave(request.nextUrl.searchParams.get("to")));

  return Response.json({ error: error instanceof Error ? error.name : null, isDefined });
}
