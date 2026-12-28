import {
  Client,
  type ClientOptions,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { expect } from "vitest";
import type { AgentScope } from "../../src/domain/agent.ts";
import {
  APP,
  browser,
  CLIENT,
  connected,
  MCP,
  send,
  standing,
} from "./agent-authorization.ts";

// The client of the library that the server of /mcp is made with, as an
// agent runs it, and what the tests of /mcp send without it.

export type Send = typeof send;

// Requests of the web, answered by an instance of the application.
export const reaching =
  (to: () => Send) => async (url: string | URL, init?: RequestInit) => {
    const asked = new Request(url, init);
    const { origin, pathname, search } = new URL(asked.url);
    expect(origin).toBe(APP);
    const answer = await to()(
      asked.method,
      `${pathname}${search}`,
      Object.fromEntries(asked.headers),
      await asked.text(),
    );
    return new Response(answer.body === "" ? null : answer.body, {
      status: answer.status,
      headers: Object.entries(answer.headers).map(([name, value]) => [
        name,
        String(value),
      ]),
    });
  };

export const NAMED = { name: "example-agent", version: "1" };

// The client of an agent that has a token, connected to /mcp.
export async function agentWith(
  token: string,
  {
    to = () => send,
    versionNegotiation = { mode: "auto" },
  }: { to?: () => Send } & Pick<ClientOptions, "versionNegotiation"> = {},
) {
  const client = new Client(NAMED, { versionNegotiation });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(MCP), {
      authProvider: { token: async () => token },
      fetch: reaching(to),
    }),
  );
  return client;
}

export const tokenOf = async (
  email: string,
  overrides?: Record<string, string>,
): Promise<string> =>
  (await connected(email, browser(), overrides)).access_token;

// A token that stands for someone, with nobody having asked for it.
export function tokenFor(
  person: string,
  scopes: readonly AgentScope[] = ["read", "publish"],
  // What it stands for the approval of, when a tool asks for that.
  grant = "approval-1",
): string {
  const token = `standing-${standing.size}`;
  standing.set(token, {
    person,
    client: CLIENT,
    grant,
    scopes,
    audience: MCP,
    expiresAt: Date.now() / 1000 + 60,
  });
  return token;
}

export const agentOf = (email: string) => agentWith(tokenFor(email));

// A call of a tool with nothing of a client but what the protocol asks for.
export const call = (
  headers: Record<string, string>,
  { path = "/mcp", name = "list_spaces", to = send } = {},
) =>
  to(
    "POST",
    path,
    {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: {} },
    }),
  );

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
