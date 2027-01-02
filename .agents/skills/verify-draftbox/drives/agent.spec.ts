import { expect, test } from "@playwright/test";
import {
  ANSWERED,
  agentOpenedAt,
  startAgent,
  stayAfterAnswer,
} from "../../../../e2e/agent.ts";
import { prove } from "../../../../e2e/identity.ts";
import { capture, OWNER } from "../drive.ts";

test("someone whom an agent sends here signs in, is asked, allows, and finds the question over when they come back to it", async ({
  page,
  request,
}) => {
  const agent = await startAgent();

  await page.goto(agent.asking);
  await prove(page, OWNER);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Allow this application?",
  );
  await expect(
    page.getByText("Your answer goes to an application on this computer:"),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveText([
    /^See the spaces and prototypes you can open, yours and/,
    /^Create spaces and prototypes, and publish versions/,
    /^Propose to give someone access to one of your prototypes/,
    /^Share or delete/,
    /^See who a space or a prototype is shared with/,
  ]);
  await capture(page, "agent-request");
  const question = page.url();
  const leave = await stayAfterAnswer(page);
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "One moment",
  );
  const goOn = page.getByRole("link", { name: "Go on" });
  await expect(goOn).toBeVisible({ timeout: 10_000 });
  await capture(page, "agent-request-going-on");
  await leave();
  await goOn.click();
  await expect(page.getByText(ANSWERED)).toBeVisible();
  // A second view of what was stored: the code gives tokens.
  const tokens = await request.post("/oauth/token", {
    form: agent.exchanging(agent.answers[0]?.get("code") ?? ""),
  });
  expect(tokens.status()).toBe(200);

  await page.goto(question);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This request cannot go on",
  );
  await capture(page, "agent-request-over");
  await agent.stop();
});

test("someone who allows an application of their computer is told that a click opens it", async ({
  page,
}) => {
  await page.goto(agentOpenedAt("com.example.agent:/callback").asking);
  await prove(page, OWNER);
  await expect(page.getByText("com.example.agent:")).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "One last step",
  );
  await expect(
    page.getByRole("link", { name: "Open the application" }),
  ).toBeVisible();
  await capture(page, "agent-request-open-application");
});

test("someone who may not create spaces and owns none is not told that the application creates any", async ({
  page,
}) => {
  await page.goto(agentOpenedAt("com.example.agent:/callback").asking);
  await prove(page, "guest@example.com");
  await expect(page.getByRole("main").getByRole("listitem").nth(1)).toHaveText(
    /^Create and publish, but only once you may yourself/,
  );
  await capture(page, "agent-request-guest");
});

test("someone who refuses sends the agent back with nothing", async ({
  page,
}) => {
  const agent = await startAgent();

  await page.goto(agent.asking);
  await prove(page, OWNER);
  await page.getByRole("button", { name: "Refuse" }).click();
  await expect(page.getByText(ANSWERED)).toBeVisible();

  expect(agent.answers[0]?.get("error")).toBe("access_denied");
  await agent.stop();
});
