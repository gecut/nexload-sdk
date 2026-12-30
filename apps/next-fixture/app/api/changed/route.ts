import { revalidator } from "@/lib/revalidator";

/** The part of a Payload request that the sender reads. This app has no Payload. */
const saveRequest = () => ({ context: {} }) as Parameters<typeof revalidator.enqueue>[0];

/**
 * Plays a save in the CMS, which is a Next.js app too. Its route files load the sender through the Payload config. With
 * `?background` it does not wait for the web app, as the hooks do.
 */
export async function POST(request: Request): Promise<Response> {
  const targets = await request.json();

  if (new URL(request.url).searchParams.has("background")) revalidator.enqueue(saveRequest(), targets);
  else await revalidator.send(targets);

  return Response.json({ isSaved: true });
}
