import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { AGENT } from "../dev/agent.ts";

// What the agent shows in the browser once it has its answer.
export const ANSWERED = "The agent has its answer.";

const CALLBACK = "/callback";

// The client of dev/agent.ts as one runs on this computer: it listens on
// a port of its own for the answer, and proves with the code it gets that
// it began the request.
export async function startAgent() {
  const verifier = randomBytes(32).toString("base64url");
  const answers: URLSearchParams[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "", "http://127.0.0.1");
    // A browser asks for an icon too.
    if (url.pathname === CALLBACK) answers.push(url.searchParams);
    response.end(ANSWERED);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the agent listens on no port");
  }
  const redirect = `http://127.0.0.1:${address.port}${CALLBACK}`;
  return {
    // Where it sends the browser of the person it asks to act for.
    asking: `/oauth/authorize?${new URLSearchParams({
      client_id: AGENT.id,
      redirect_uri: redirect,
      response_type: "code",
      scope: "read publish",
      state: "begun",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    })}`,
    // What it was answered, one for each time the browser was sent back.
    answers,
    // What it sends with a code to get its tokens.
    exchanging: (code: string) => ({
      client_id: AGENT.id,
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
    }),
    async stop() {
      server.close();
      await once(server, "close");
    },
  };
}
