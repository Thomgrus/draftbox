import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ANSWERED, startAgent, stayAfterAnswer } from "./agent.ts";
import { prove } from "./identity.ts";

const WORDS = {
  "en-GB": { allow: "Allow", refuse: "Refuse", goOn: "Go on" },
  "fr-FR": { allow: "Autoriser", refuse: "Refuser", goOn: "Continuer" },
};

for (const locale of ["en-GB", "fr-FR"] as const) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale });

    test("someone whom an agent sends here signs in, is asked on a page that everyone can use, allows, and the agent gets its tokens", async ({
      page,
      request,
    }) => {
      const agent = await startAgent();

      await page.goto(agent.asking);
      await prove(page, "owner@example.com");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("Example Agent")).toBeVisible();
      await expect(page.getByText("owner@example.com").first()).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      const leave = await stayAfterAnswer(page);
      await page.getByRole("button", { name: WORDS[locale].allow }).click();
      const goOn = page.getByRole("link", { name: WORDS[locale].goOn });
      await expect(goOn).toBeVisible();
      const between = await new AxeBuilder({ page }).analyze();
      await leave();
      await goOn.click();
      await expect(page.getByText(ANSWERED)).toBeVisible();
      const [answer] = agent.answers;
      const tokens = await request.post("/oauth/token", {
        form: agent.exchanging(answer?.get("code") ?? ""),
      });
      await agent.stop();

      expect(violations).toEqual([]);
      expect(between.violations).toEqual([]);
      expect(answer?.get("state")).toBe("begun");
      expect(tokens.status()).toBe(200);
      expect(await tokens.json()).toMatchObject({
        token_type: "Bearer",
        scope: "read publish",
      });
    });

    test("someone who refuses sends the agent back with nothing", async ({
      page,
    }) => {
      const agent = await startAgent();

      await page.goto(agent.asking);
      await prove(page, "owner@example.com");
      await page.getByRole("button", { name: WORDS[locale].refuse }).click();
      await expect(page.getByText(ANSWERED)).toBeVisible();
      await agent.stop();

      expect(
        agent.answers.map((answer) => [
          answer.get("error"),
          answer.get("code"),
          answer.get("state"),
        ]),
      ).toEqual([["access_denied", null, "begun"]]);
    });
  });
}

test("someone whose session ends while they are asked signs in again, and their answer goes on", async ({
  page,
  context,
}) => {
  const agent = await startAgent();
  await page.goto(agent.asking);
  await prove(page, "owner@example.com");
  await context.clearCookies({ name: "__Host-session" });

  await page.getByRole("button", { name: "Allow" }).click();
  // The identity provider still knows them, and sends them back at once.
  await expect
    .poll(async () => (await context.cookies()).map(({ name }) => name))
    .toContain("__Host-session");
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText(ANSWERED)).toBeVisible();
  await agent.stop();

  expect(agent.answers.map((answer) => answer.get("error"))).toEqual([null]);
});

test("an answer goes on to an agent at a host that no content security policy can spell", async ({
  page,
}) => {
  const agent = await startAgent("localhost.");
  await page.goto(agent.asking);
  await prove(page, "owner@example.com");

  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText(ANSWERED)).toBeVisible();
  await agent.stop();

  expect(agent.answers.map((answer) => answer.get("error"))).toEqual([null]);
});
