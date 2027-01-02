import { chromium } from "@playwright/test";
import { listen } from "../../src/adapters/node/server.ts";

// Starts what answers the application as the Gotenberg of an installation
// does, as far as it asks: it opens the address it is given in the Chromium
// of Playwright and answers with a picture of it. It holds a page back from
// nothing, unlike that one: it is for sites that mean no harm.
export async function startCamera(): Promise<{
  readonly origin: string;
  readonly stop: () => Promise<void>;
}> {
  const browser = await chromium.launch();
  const server = await listen(
    async (request) => {
      const asked = await request.formData();
      const number = (name: string) => Number(asked.get(name));
      const viewport = { width: number("width"), height: number("height") };
      const context = await browser.newContext({ viewport });
      try {
        const page = await context.newPage();
        const devtools = await context.newCDPSession(page);
        const wanted: Record<string, string> = JSON.parse(
          String(asked.get("emulatedMediaFeatures")),
        );
        await devtools.send("Emulation.setEmulatedMedia", {
          features: Object.entries(wanted).map(([name, value]) => ({
            name,
            value,
          })),
        });
        await page.goto(String(asked.get("url")));
        // Chromium has no picture of a page before it first draws it.
        await page.evaluate("new Promise(requestAnimationFrame)");
        // Playwright by itself writes no WebP.
        const { data } = await devtools.send("Page.captureScreenshot", {
          format: "webp",
          quality: number("quality"),
          clip: { x: 0, y: 0, ...viewport, scale: number("deviceScaleFactor") },
        });
        return new Response(Buffer.from(data, "base64"));
      } finally {
        await context.close();
      }
    },
    { host: "127.0.0.1", port: 0 },
    { grace: 0, report: (error) => console.error(error) },
  );
  return {
    origin: `http://127.0.0.1:${server.port}`,
    async stop() {
      await server.stop();
      await browser.close();
    },
  };
}
