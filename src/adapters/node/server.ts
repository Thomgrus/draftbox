import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer as createClearServer } from "node:http";
import { createServer as createEncryptedServer } from "node:https";
import {
  getRequestListener,
  type Http2Bindings,
  type HttpBindings,
  RequestError,
} from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { z } from "zod";
import type { ListenSettings } from "./settings.ts";

// Where a server that listens on a port is, which Node types as what it may
// tell of any server.
const Listening = z.object({ port: z.number() });

// Answers the requests that reach this machine at the address of settings
// as answer says, once it resolves. answer is handed what Node made of
// each request with it, and may answer on that by itself: what it resolves
// to is then sent nowhere. Fails when it cannot listen there, or
// cannot read the files of its certificate. A request's address is made of
// the host the request names and of how the connection came: what stands
// in front of the server has to pass the host on as it got it.
export async function listen(
  answer: (
    request: Request,
    exchange: HttpBindings | Http2Bindings,
  ) => Promise<Response>,
  settings: ListenSettings,
  options: {
    // How long a request under way has to finish once the server stops,
    // in milliseconds.
    readonly grace: number;
    // Told of an answer that rejects and of a failure to take a connection.
    readonly report: (error: unknown) => void;
  },
): Promise<{
  // Where it listens: the port of settings, or one that was free for 0.
  readonly port: number;
  readonly stop: () => Promise<void>;
}> {
  // The library makes Request and Response its own for the whole process.
  // The requests it hands over are of that making: a router that builds a
  // request from the one it got, as its middlewares do, fails without it.
  const respond = getRequestListener(
    async (request, exchange) => {
      const response = await answer(request, exchange);
      return exchange.outgoing.headersSent ? RESPONSE_ALREADY_SENT : response;
    },
    {
      errorHandler(error) {
        // A request that the library cannot read is the client's doing.
        if (error instanceof RequestError) {
          return new Response(null, { status: 400 });
        }
        options.report(error);
        return new Response(null, { status: 500 });
      },
    },
  );
  let stopping = false;
  const handle: typeof respond = async (incoming, outgoing) => {
    // A connection that a client keeps open after its answer would hold a
    // server that stops until the client lets go: it is closed as soon as
    // its answer has left.
    outgoing.once("close", () => {
      if (stopping) setImmediate(() => server.closeIdleConnections());
    });
    // A request may name a whole address in place of a path, which would
    // then pass for the host it names and for how the connection came.
    if (!String(incoming.url).startsWith("/")) {
      outgoing.statusCode = 400;
      outgoing.end();
      return;
    }
    await respond(incoming, outgoing);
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
  server.listen(settings.port, settings.host);
  await once(server, "listening");
  // Left untold, a connection that cannot be taken would stop the process.
  server.on("error", options.report);
  return {
    port: Listening.parse(server.address()).port,
    // Takes no new request, lets those under way finish, and cuts off
    // those that have not when their time is up.
    stop: () =>
      new Promise<void>((resolve) => {
        stopping = true;
        const late = setTimeout(
          () => server.closeAllConnections(),
          options.grace,
        );
        server.close(() => {
          clearTimeout(late);
          resolve();
        });
      }),
  };
}
