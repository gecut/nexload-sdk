import { createSocket } from "node:dgram";

const HEADER_BYTES = 12;
const NXDOMAIN = 3;
/** One A record for the name of the question: 127.0.0.1 for 60 seconds. */
const A_RECORD = Buffer.from([0xc0, HEADER_BYTES, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 127, 0, 0, 1]);

function answerTo(query, found) {
  let end = HEADER_BYTES;

  while (query[end] !== 0) end += query[end] + 1;

  // The question ends with the zero of the name, its type and its class.
  const reply = Buffer.from(query.subarray(0, end + 5));
  reply.writeUInt16BE(0x8180 | (found ? 0 : NXDOMAIN), 2);
  reply.writeUInt16BE(found ? 1 : 0, 6);
  reply.writeUInt32BE(0, 8);

  return found ? Buffer.concat([reply, A_RECORD]) : reply;
}

/**
 * A DNS server on 127.0.0.1.
 * `silent` never answers, `nxdomain` knows no name, `a` answers every question, `a-on-retry` drops the first one.
 */
export async function startDnsServer({ reply }) {
  const socket = createSocket("udp4");
  let queries = 0;

  socket.on("message", (query, { address, port }) => {
    queries += 1;

    if (reply === "silent" || (reply === "a-on-retry" && queries === 1)) return;

    socket.send(answerTo(query, reply !== "nxdomain"), port, address);
  });
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, "127.0.0.1", resolve);
  });

  return {
    address: `127.0.0.1:${socket.address().port}`,
    queries: () => queries,
    close: () => new Promise((resolve) => { socket.close(resolve); }),
  };
}
