import { describe, expect, test } from "vitest";
import type { AgentGrantRepository } from "../../src/application/ports/driven.ts";
import { clientNameOf, parseClientId } from "../../src/domain/agent.ts";
import type { AgentGrant } from "../../src/domain/agent-grant.ts";
import type { Email } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";
import { guest, owner } from "./store.ts";

// What a person gave a client, and what the client holds of it. Each lasts
// for that many seconds from when it is stored.
export type Allowed = Omit<AgentGrant, "endsAt"> & {
  readonly person: Email;
  readonly lasts: number;
  readonly holds: readonly {
    readonly kind: "AuthorizationCode" | "AccessToken" | "RefreshToken";
    readonly lasts: number;
    readonly used?: true;
  }[];
};

// Hands over a storage that holds nothing, on a clock that stands still.
export type OpenAgentGrants = () => Promise<{
  readonly repository: AgentGrantRepository;
  readonly allow: (allowed: Allowed) => Promise<unknown>;
  // Sets the clock that many seconds after it was opened.
  readonly after: (seconds: number) => void;
  readonly start: Date;
}>;

const agent = unwrap(parseClientId("https://agent.example/client.json"));
const other = unwrap(parseClientId("https://other.example/client.json"));
const HOUR = 3600;

const allowed: Allowed = {
  person: owner,
  client: agent,
  name: clientNameOf("Example Agent"),
  scopes: new Set(["read", "publish"]),
  allowedAt: new Date("2026-02-28T09:00:00Z"),
  lasts: 2 * HOUR,
  holds: [
    { kind: "AccessToken", lasts: 60 },
    { kind: "RefreshToken", lasts: 2 * HOUR },
  ],
};

export function agentGrantRepositoryContract(open: OpenAgentGrants): void {
  describe("AgentGrantRepository", () => {
    test("tells each grant of a person, once, and none of someone else", async () => {
      const { repository, allow, start } = await open();
      const unnamed: Allowed = {
        ...allowed,
        client: other,
        name: undefined,
        scopes: new Set(["read"]),
      };
      await allow(allowed);
      await allow(unnamed);
      await allow({ ...allowed, person: guest, scopes: new Set(["publish"]) });

      const told = await repository.usableOf(owner);

      const { client, name, scopes, allowedAt } = allowed;
      const endsAt = new Date(start.getTime() + 2 * HOUR * 1000);
      expect(told).toHaveLength(2);
      expect(told).toContainEqual({
        client,
        name,
        scopes,
        allowedAt,
        endsAt,
      });
      expect(told).toContainEqual({
        client: other,
        name: undefined,
        scopes: new Set(["read"]),
        allowedAt,
        endsAt,
      });
      expect(await repository.usableOf(guest)).toMatchObject([
        { scopes: new Set(["publish"]) },
      ]);
    });

    test("tells what a grant gives, scope by scope: one that gives to publish gives no space to create", async () => {
      const { repository, allow } = await open();
      const every = new Set(["read", "publish", "create-space"] as const);
      await allow({ ...allowed, person: guest, scopes: every });
      await allow(allowed);

      expect(await repository.usableOf(guest)).toMatchObject([
        { scopes: every },
      ]);
      expect(await repository.usableOf(owner)).toMatchObject([
        { scopes: new Set(["read", "publish"]) },
      ]);
    });

    test.each([
      [
        "a code, until the grant ends, the latest it can lead to",
        "AuthorizationCode",
        2 * HOUR,
      ],
      ["a refresh token, until the grant ends", "RefreshToken", 2 * HOUR],
      ["an access token, until that ends", "AccessToken", 60],
    ] as const)(
      "tells a grant whose client holds only %s",
      async (_, kind, ends) => {
        const { repository, allow, after, start } = await open();
        await allow({ ...allowed, holds: [{ kind, lasts: 60 }] });

        after(59);
        const told = await repository.usableOf(owner);
        after(60);

        expect(told.map(({ endsAt }) => endsAt)).toEqual([
          new Date(start.getTime() + ends * 1000),
        ]);
        expect(await repository.usableOf(owner)).toEqual([]);
      },
    );

    test("tells no grant that nothing can be done with: with no code or token, with those it had used, or over", async () => {
      const { repository, allow, after } = await open();
      const refresh = { kind: "RefreshToken", lasts: 4 * HOUR } as const;
      await allow({ ...allowed, holds: [] });
      await allow({ ...allowed, holds: [{ ...refresh, used: true }] });
      await allow({ ...allowed, holds: [refresh] });

      after(2 * HOUR - 1);
      const before = await repository.usableOf(owner);
      after(2 * HOUR);

      expect(before).toHaveLength(1);
      expect(await repository.usableOf(owner)).toEqual([]);
    });

    test("ends every grant that a person gave a client, and no other", async () => {
      const { repository, allow } = await open();
      await allow(allowed);
      await allow({ ...allowed, scopes: new Set(["read"]) });
      await allow({ ...allowed, client: other });
      await allow({ ...allowed, person: guest });

      const revoked = await repository.revoke(owner, agent);

      expect(revoked).toBe(true);
      expect(await repository.usableOf(owner)).toMatchObject([
        { client: other },
      ]);
      expect(await repository.usableOf(guest)).toMatchObject([
        { client: agent },
      ]);
    });

    test("changes nothing for a client that the person gave nothing", async () => {
      const { repository, allow } = await open();
      await allow({ ...allowed, person: guest });

      const revoked = await repository.revoke(owner, agent);

      expect(revoked).toBe(false);
      expect(await repository.usableOf(guest)).toHaveLength(1);
    });
  });
}
