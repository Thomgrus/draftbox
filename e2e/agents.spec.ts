import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { APP } from "../playwright.config.ts";
import {
  ANSWERED,
  agentOpenedAt,
  proposedBy,
  startAgent,
  stayAfterAnswer,
} from "./agent.ts";
import { prove } from "./identity.ts";

const WORDS = {
  "en-GB": {
    allow: "Allow",
    refuse: "Refuse",
    give: "Give access",
    goOn: "Go on",
    open: "Open the application",
    revokeAccess:
      "Revoke access: Example Agent (agent.example/oauth/client.json)",
    revoke: "Revoke Example Agent (agent.example/oauth/client.json)",
  },
  "fr-FR": {
    allow: "Autoriser",
    refuse: "Refuser",
    give: "Donner l’accès",
    goOn: "Continuer",
    open: "Ouvrir l’application",
    revokeAccess:
      "Révoquer l’accès : Example Agent (agent.example/oauth/client.json)",
    revoke: "Révoquer Example Agent (agent.example/oauth/client.json)",
  },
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
      // Hidden from everyone while the browser may be on its way.
      await expect(goOn).toBeHidden();
      await expect(goOn).toBeVisible({ timeout: 10_000 });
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

    test("someone who allows an application of their computer has the browser open it at a click, and it gets its tokens", async ({
      page,
      request,
    }) => {
      const agent = agentOpenedAt("com.example.agent:/callback");

      await page.goto(agent.asking);
      await prove(page, "owner@example.com");
      await page.getByRole("button", { name: WORDS[locale].allow }).click();
      const open = page.getByRole("link", { name: WORDS[locale].open });
      await expect(open).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      const answered = page.waitForResponse("**/oauth/authorize/*");
      await open.click();
      const opened = new URL(
        (await (await answered).headerValue("location")) ?? "",
      );
      // The browser has nothing to open, and leaves them where they were.
      await expect(open).toBeVisible();
      const tokens = await request.post("/oauth/token", {
        form: agent.exchanging(opened.searchParams.get("code") ?? ""),
      });

      expect(violations).toEqual([]);
      expect(opened.protocol).toBe("com.example.agent:");
      expect(opened.searchParams.get("state")).toBe("begun");
      expect(tokens.status()).toBe(200);
    });

    test("someone who revokes an agent they allowed finds it gone from a page that everyone can use, and its tokens are refused", async ({
      page,
      request,
    }) => {
      const agent = await startAgent();
      const person = `revokes-${locale}@example.com`.toLowerCase();
      await page.goto(agent.asking);
      await prove(page, person);
      await page.getByRole("button", { name: WORDS[locale].allow }).click();
      await expect(page.getByText(ANSWERED)).toBeVisible();
      await agent.stop();
      const tokens = await request.post("/oauth/token", {
        form: agent.exchanging(agent.answers[0]?.get("code") ?? ""),
      });
      const { refresh_token } = await tokens.json();

      await page.goto("/");
      await page.getByRole("link", { name: "Applications" }).click();
      await expect(page.getByText("Example Agent")).toBeVisible();
      await page.getByLabel(WORDS[locale].revoke).click();
      const revoke = page.getByRole("button", {
        name: WORDS[locale].revokeAccess,
      });
      await expect(revoke).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      await revoke.click();
      await expect(page.getByText("Example Agent")).toBeHidden();
      const none = await new AxeBuilder({ page }).analyze();
      const refreshed = await request.post("/oauth/token", {
        form: agent.refreshing(refresh_token),
      });

      expect(violations).toEqual([]);
      expect(none.violations).toEqual([]);
      expect(refreshed.status()).toBe(400);
      expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" });
    });

    test("someone to whom an agent proposes to share a prototype confirms it on a page that everyone can use, and the same link gives nothing more", async ({
      page,
      request,
    }) => {
      const agent = await startAgent();
      await page.goto(agent.asking);
      await prove(page, "owner@example.com");
      await page.getByRole("button", { name: WORDS[locale].allow }).click();
      await expect(page.getByText(ANSWERED)).toBeVisible();
      await agent.stop();
      const tokens = await request.post("/oauth/token", {
        form: agent.exchanging(agent.answers[0]?.get("code") ?? ""),
      });
      const { access_token } = await tokens.json();
      const created = async (path: string, data: unknown) =>
        (
          await page.request.post(path, { data, headers: { origin: APP } })
        ).json();
      const space = await created("/api/spaces", { name: `For ${locale}` });
      const prototype = await created(`/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      });
      const asked = { prototype: prototype.id, email: "guest@example.com" };
      const link = await proposedBy(request, access_token, asked);
      const second = await proposedBy(request, access_token, asked);
      const axe = async () =>
        (await new AxeBuilder({ page }).analyze()).violations;

      await page.goto(link);
      const give = page.getByRole("button", { name: WORDS[locale].give });
      await expect(give).toBeVisible();
      await expect(page.getByText("guest@example.com")).toBeVisible();
      const asking = await axe();
      await give.click();
      await expect(page.getByRole("region")).toContainText("guest@example.com");
      await page.goto(second);
      await expect(page.getByText("guest@example.com")).toBeVisible();
      await expect(give).toBeHidden();
      const already = await axe();
      const answered = await page.goto(link);
      const over = await axe();

      expect(asking).toEqual([]);
      expect(already).toEqual([]);
      expect(answered?.status()).toBe(404);
      expect(over).toEqual([]);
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

test("someone whose session ends before they open the application signs in again, and has the browser open it at a click", async ({
  page,
  context,
}) => {
  const agent = agentOpenedAt("com.example.agent:/callback");
  await page.goto(agent.asking);
  await prove(page, "owner@example.com");
  await page.getByRole("button", { name: "Allow" }).click();
  const open = page.getByRole("link", { name: "Open the application" });
  await expect(open).toBeVisible();
  // Of the identity provider too: they prove who they are again.
  await context.clearCookies({ name: /^(?!__(Host|Secure)-authorization)/ });

  await open.click();
  await prove(page, "owner@example.com");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "One last step",
  );
  const answered = page.waitForResponse("**/oauth/authorize/*");
  await open.click();

  expect(await (await answered).headerValue("location")).toMatch(
    /^com\.example\.agent:\/callback\?code=/,
  );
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
