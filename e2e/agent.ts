import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Page } from "@playwright/test";
import { AGENT, clientAnsweredAt } from "../dev/agent.ts";

// Has what comes after an answer say nothing, so that the page that goes
// on to it by itself stays, until what this gives is called: its link then
// goes on.
export async function stayAfterAnswer(page: Page) {
  const next = "**/oauth/authorize/*";
  await page.route(next, (route) => route.fulfill({ status: 204 }));
  return () => page.unroute(next);
}

// What the agent shows in the browser once it has its answer.
export const ANSWERED = "The agent has its answer.";

const CALLBACK = "/callback";

// A request of a client for tokens, answered at an address, and what
// proves that the client began it.
function requestOf(id: string, redirect: string) {
  const verifier = randomBytes(32).toString("base64url");
  return {
    // Where it sends the browser of the person it asks to act for.
    asking: `/oauth/authorize?${new URLSearchParams({
      client_id: id,
      redirect_uri: redirect,
      response_type: "code",
      scope: "read publish create-space",
      state: "begun",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    })}`,
    // What it sends with a code to get its tokens.
    exchanging: (code: string) => ({
      client_id: id,
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
    }),
    // What it sends with a refresh token to get others.
    refreshing: (token: string) => ({
      client_id: id,
      grant_type: "refresh_token",
      refresh_token: token,
    }),
  };
}

// The client of dev/agent.ts as an application that a computer opens at an
// address of a scheme of its own. No computer has it: what a browser hands
// over goes nowhere. It may call itself something else.
export const agentOpenedAt = (redirect: string, name?: string) =>
  requestOf(clientAnsweredAt(redirect, name), redirect);

// The client of dev/agent.ts as one runs on this computer: it listens on
// a port of its own for the answer, and proves with the code it gets that
// it began the request. Named by a host, it is a site that answers there.
// It keeps what it is told, then sends the browser on to a page of its own
// at another origin, as many do.
export async function startAgent(host?: string) {
  const answers: URLSearchParams[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "", "http://127.0.0.1");
    // A browser asks for an icon too.
    if (url.pathname !== CALLBACK) return response.end(ANSWERED);
    answers.push(url.searchParams);
    const { port } = new URL(redirect);
    response.writeHead(302, { location: `http://localhost:${port}/` });
    return response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the agent listens on no port");
  }
  const redirect = `http://${host ?? "127.0.0.1"}:${address.port}${CALLBACK}`;
  const id = host === undefined ? AGENT.id : clientAnsweredAt(redirect);
  return {
    ...requestOf(id, redirect),
    // What it was answered, one for each time the browser was sent back.
    answers,
    async stop() {
      server.close();
      await once(server, "close");
    },
  };
}
