import { readFile } from "node:fs/promises";
import { createServer as createClearServer } from "node:http";
import { createServer as createEncryptedServer } from "node:https";
import { getRequestListener } from "@hono/node-server";
import type { ListenSettings } from "./settings.ts";

// Answers the requests that reach this machine at the address of settings
// as answer says, once it resolves. Fails when it cannot listen there, or
// cannot read the files of its certificate. A request's address is made of
// the host the request names and of how the connection came: what stands
// in front of the server has to pass the host on as it got it.
export async function listen(
  answer: (request: Request) => Promise<Response>,
  settings: ListenSettings,
  // How long a request under way has to finish once the server stops, in
  // milliseconds.
  grace: number,
): Promise<{ readonly stop: () => Promise<void> }> {
  const respond = getRequestListener(answer);
  let stopping = false;
  // A connection that a client keeps open after its answer would hold a
  // server that stops until the client lets go: it is closed as soon as
  // its answer has left.
  const handle: typeof respond = (incoming, outgoing) => {
    outgoing.once("close", () => {
      if (stopping) setImmediate(() => server.closeIdleConnections());
    });
    return respond(incoming, outgoing);
  };
  const server =
    settings.tls === undefined
      ? createClearServer(handle)
      : createEncryptedServer(
          {
            cert: await readFile(settings.tls.cert),
            key: await readFile(settings.tls.key),
          },
          handle,
        );
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
    server.listen(settings.port, settings.host);
  });
  return {
    // Takes no new request, lets those under way finish, and cuts off
    // those that have not when their time is up.
    stop: () =>
      new Promise<void>((resolve) => {
        stopping = true;
        const late = setTimeout(() => server.closeAllConnections(), grace);
        server.close(() => {
          clearTimeout(late);
          resolve();
        });
      }),
  };
}
