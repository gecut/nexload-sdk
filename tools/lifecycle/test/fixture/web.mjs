import { createServer } from "node:net";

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

/**
 * Plays a web app that is down: it ends each connection without an answer. It keeps its port, because another server of
 * this machine can take a port that is free again, and would then answer.
 */
export async function startDownWeb() {
  const server = createServer((socket) => socket.destroy());

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
