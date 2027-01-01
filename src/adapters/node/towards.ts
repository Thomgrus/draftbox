import { once } from "node:events";
import { connect } from "node:net";
import { urlToHttpOptions } from "node:url";
import { z } from "zod";
import { listen } from "./server.ts";

// An end of a connection that is open, which Node types as what it may tell
// of any.
const End = z.object({ address: z.string(), family: z.string() });

const HTTP = 80;

// The address of this machine that a connection to peer leaves from, and how
// a URL spells it. Fails when nothing takes the connection there within
// patience milliseconds.
async function hereTowards(peer: URL, patience: number) {
  const { hostname, port } = urlToHttpOptions(peer);
  const socket = connect(Number(port ?? HTTP), String(hostname));
  try {
    await once(socket, "connect", { signal: AbortSignal.timeout(patience) });
    const { address: host, family } = End.parse(socket.address());
    return { host, name: family === "IPv6" ? `[${host}]` : host };
  } finally {
    socket.destroy();
  }
}

// Answers the requests that reach this machine from where peer is, an http
// address, and from no other network it is on: at a port of its own and at
// the one address that peer finds it by, which nobody has to tell it. Fails
// when nothing answers at peer within patience milliseconds.
export async function listenTowards(
  peer: URL,
  patience: number,
  answer: Parameters<typeof listen>[0],
  options: Parameters<typeof listen>[2],
): Promise<{ readonly origin: string; readonly stop: () => Promise<void> }> {
  const { host, name } = await hereTowards(peer, patience);
  const { port, stop } = await listen(answer, { host, port: 0 }, options);
  return { origin: `http://${name}:${port}`, stop };
}
