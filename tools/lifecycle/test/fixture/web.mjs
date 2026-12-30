import { listen, readBody } from "./shared.mjs";

/** Plays the web app: it takes each revalidate request and keeps the tags. */
export async function startWeb() {
  const tags = new Set();
  const server = await listen(async (request, response) => {
    const body = await readBody(request);

    if (request.method === "POST") {
      for (const tag of JSON.parse(body.toString()).tags) tags.add(tag);
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  });

  return { ...server, tags };
}

/** Gives the address of a web app that is down: nothing listens on its port. */
export async function downWebUrl() {
  const server = await listen(() => {});

  await server.close();

  return server.url;
}
