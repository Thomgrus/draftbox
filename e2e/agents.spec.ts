import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ANSWERED, startAgent } from "./agent.ts";
import { prove } from "./identity.ts";

const WORDS = {
  "en-GB": { allow: "Allow", refuse: "Refuse" },
  "fr-FR": { allow: "Autoriser", refuse: "Refuser" },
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
      await page.getByRole("button", { name: WORDS[locale].allow }).click();
      await expect(page.getByText(ANSWERED)).toBeVisible();
      const [answer] = agent.answers;
      const tokens = await request.post("/oauth/token", {
        form: agent.exchanging(answer?.get("code") ?? ""),
      });
      await agent.stop();

      expect(violations).toEqual([]);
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
