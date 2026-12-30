import { revalidator } from "@/lib/revalidator";

/** Plays a save in the CMS, which is a Next.js app too. Its route files load the sender through the Payload config. */
export async function POST(request: Request): Promise<Response> {
  await revalidator.send(await request.json());

  return Response.json({ isSent: true });
}
