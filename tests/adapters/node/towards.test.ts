import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { listenTowards } from "../../../src/adapters/node/towards.ts";
import { freePort } from "../../run-resources.ts";

const OPTIONS = { grace: 0, report: () => {} };
const answer = async (request: Request) => new Response(request.url);
// Long enough for a busy machine.
const PATIENCE = 10_000;

// Something that takes connections at an address of this machine.
async function peerAt(host: string) {
  const held = new Set<{ destroy: () => void }>();
  const peer: Server = createServer((socket) => void held.add(socket));
  const port = await freePort();
  peer.listen(port, host);
  await once(peer, "listening");
  onTestFinished(() => {
    for (const socket of held) socket.destroy();
    peer.close();
  });
  return { port, held };
}

describe("listening towards a peer", () => {
  test.each([
    ["127.0.0.1", "127.0.0.1", /^http:\/\/127\.0\.0\.1:[1-9]\d*$/],
    ["::1", "[::1]", /^http:\/\/\[::1\]:[1-9]\d*$/],
  ])(
    "answers at the address that the peer at %s finds this machine by, and stops",
    async (host, name, where) => {
      const { port } = await peerAt(host);

      const { origin, stop } = await listenTowards(
        new URL(`http://${name}:${port}`),
        PATIENCE,
        answer,
        OPTIONS,
      );

      expect(origin).toMatch(where);
      expect(await (await fetch(`${origin}/page`)).text()).toBe(
        `${origin}/page`,
      );
      await stop();
      await expect(fetch(origin)).rejects.toThrow();
    },
  );

  test("leaves the peer with no connection", async () => {
    const { port, held } = await peerAt("127.0.0.1");

    const { stop } = await listenTowards(
      new URL(`http://127.0.0.1:${port}`),
      PATIENCE,
      answer,
      OPTIONS,
    );
    await stop();

    await vi.waitFor(() => expect(held.size).toBe(1));
    const [socket] = held;
    await vi.waitFor(() => expect(socket).toMatchObject({ readable: false }));
  });

  test("has nowhere to answer when nothing is there", async () => {
    const peer = new URL(`http://127.0.0.1:${await freePort()}`);

    await expect(
      listenTowards(peer, PATIENCE, answer, OPTIONS),
    ).rejects.toMatchObject({ code: "ECONNREFUSED" });
  });

  test("gives up on a peer that takes no connection in time", async () => {
    const { port } = await peerAt("127.0.0.1");
    const late = new Error("late");
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort(late));
    onTestFinished(() => timeout.mockRestore());
    const peer = new URL(`http://127.0.0.1:${port}`);

    await expect(
      listenTowards(peer, PATIENCE, answer, OPTIONS),
    ).rejects.toMatchObject({ name: "AbortError", cause: late });
    expect(timeout).toHaveBeenCalledWith(PATIENCE);
  });
});
