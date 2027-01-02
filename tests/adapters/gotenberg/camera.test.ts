import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import { describe, expect, onTestFinished, test } from "vitest";
import {
  CameraRefusalError,
  gotenbergCamera,
} from "../../../src/adapters/gotenberg/camera.ts";
import { parseCameraOrigin } from "../../../src/adapters/gotenberg/settings.ts";
import type { Site } from "../../../src/application/ports/site.ts";
import { LIMITS } from "../../../src/domain/limits.ts";
import { webp } from "../../picture.ts";
import { unwrap } from "../../unwrap.ts";

// Of a picture, in bytes.
const HEADER = 30;
const SHOWN = "http://192.0.2.4:4000";
// Long enough for a busy machine.
const PATIENCE = 10_000;
const site: Site = async () => undefined;

// Something that stands where Gotenberg is, answers each request as told and
// writes down what it was asked.
async function standing(answer: (response: ServerResponse) => void) {
  const asked: { route: string; fields: Record<string, unknown> }[] = [];
  const server = createServer(async (request, response) => {
    const { method, url, headers } = request;
    const type = String(headers["content-type"]);
    const body = new Uint8Array(await buffer(request));
    const form = await new Response(body, {
      headers: { "content-type": type },
    }).formData();
    asked.push({
      route: `${method} ${url}`,
      fields: Object.fromEntries(form),
    });
    answer(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === "string") throw new Error();
  return { origin: `http://127.0.0.1:${address.port}`, asked };
}

// One shot by the camera there, and what became of the site meanwhile.
async function shooting(origin: string, patience = PATIENCE) {
  const shows: unknown[] = [];
  const camera = gotenbergCamera(
    unwrap(parseCameraOrigin(origin)),
    patience,
    async (shown) => {
      shows.push(shown);
      return { origin: SHOWN, stop: async () => void shows.push("stopped") };
    },
  );
  const shot = await camera.shoot(site).catch((error: unknown) => error);
  return { shot, shows };
}

describe("the camera", () => {
  test("has Gotenberg open the site at its root, in a window twice as wide as the picture and without motion, shows the site for the time of the shot, and hands the picture over", async () => {
    const picture = webp();
    const { origin, asked } = await standing((response) =>
      response.end(picture),
    );

    const { shot, shows } = await shooting(origin);

    expect(shot).toEqual({ kind: "taken", picture });
    expect(shows).toEqual([site, "stopped"]);
    expect(asked).toEqual([
      {
        route: "POST /forms/chromium/screenshot/url",
        fields: {
          url: `${SHOWN}/`,
          width: "1280",
          height: "800",
          clip: "true",
          deviceScaleFactor: "0.5",
          format: "webp",
          quality: "75",
          waitDelay: "1s",
          emulatedMediaFeatures: '{"prefers-reduced-motion":"reduce"}',
        },
      },
    ]);
  });

  test.each([
    ["no picture", 200, "Forbidden"],
    ["a picture of another size", 200, webp({ width: 800 })],
    ["nothing at all", 204, undefined],
  ])("fails with %s", async (_, status, body) => {
    const { origin } = await standing((response) => {
      response.statusCode = status;
      response.end(body);
    });

    const { shot, shows } = await shooting(origin);

    expect(shot).toEqual({ kind: "failed", reason: "invalid-preview-picture" });
    expect(shows).toEqual([site, "stopped"]);
  });

  test("is given up on once it sends more than a picture may hold, were it a picture until then", async () => {
    const heaviest = webp({ pixels: LIMITS.previewPictureSize - HEADER });
    const { origin } = await standing((response) => {
      // And never ends.
      response.write(heaviest, () =>
        setTimeout(() => response.write("x"), 200),
      );
    });

    const { shot } = await shooting(origin);

    expect(shot).toEqual({ kind: "failed", reason: "invalid-preview-picture" });
  });

  test.each([400, 403, 409, 500, 503])(
    "fails with status %i, and with no word of what the answer says",
    async (status) => {
      const { origin } = await standing((response) => {
        response.statusCode = status;
        response.end("http://192.0.2.9/secret was refused");
      });

      const { shot } = await shooting(origin);

      expect(shot).toEqual({ kind: "failed", reason: String(status) });
    },
  );

  test.each([302, 401, 404, 429, 499])(
    "is none when it answers %i, whatever the site",
    async (status) => {
      const { origin, asked } = await standing((response) => {
        response.writeHead(status, { location: "/elsewhere" });
        response.end();
      });

      const { shot, shows } = await shooting(origin);

      expect(shot).toBeInstanceOf(CameraRefusalError);
      expect(shot).toMatchObject({ status, message: String(status) });
      expect(shows).toEqual([site, "stopped"]);
      expect(asked).toHaveLength(1);
    },
  );

  test.each<[string, (response: ServerResponse) => void]>([
    ["hangs up", (response) => response.destroy()],
    [
      "hangs up in the middle of a picture",
      (response) => {
        response.writeHead(200, { "content-length": 1000 });
        response.write(webp(), () => response.destroy());
      },
    ],
  ])("is lost when it %s", async (_, answer) => {
    const { origin } = await standing(answer);

    const { shot, shows } = await shooting(origin);

    expect(shot).toEqual({ kind: "lost", failure: expect.any(Error) });
    expect(shows).toEqual([site, "stopped"]);
  });

  test("is lost when it takes longer than it is given", async () => {
    const { origin } = await standing(() => {});

    const { shot } = await shooting(origin, 300);

    expect(shot).toMatchObject({
      kind: "lost",
      failure: { name: "TimeoutError" },
    });
  });

  test("asks for nothing when the site cannot be shown", async () => {
    const { origin, asked } = await standing((response) =>
      response.end(webp()),
    );
    const nowhere = new Error("nowhere to show it");
    const camera = gotenbergCamera(
      unwrap(parseCameraOrigin(origin)),
      PATIENCE,
      () => Promise.reject(nowhere),
    );

    await expect(camera.shoot(site)).rejects.toBe(nowhere);
    expect(asked).toEqual([]);
  });
});
