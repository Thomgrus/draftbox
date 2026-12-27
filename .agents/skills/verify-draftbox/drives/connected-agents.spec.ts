import { expect, type Page, test } from "@playwright/test";
import { clientAnsweredAt } from "../../../../dev/agent.ts";
import { agentOpenedAt } from "../../../../e2e/agent.ts";
import { capture, signInAs } from "../drive.ts";

const REDIRECT = "com.example.agent:/callback";
// What the buttons call the one that is revoked.
const MINE = `Example Agent (${clientAnsweredAt(REDIRECT).replace("https://", "")})`;

// Has an agent ask who is signed in, who allows, and get its tokens.
async function allow(page: Page, agent: ReturnType<typeof agentOpenedAt>) {
  await page.goto(agent.asking);
  await page.getByRole("button", { name: "Allow" }).click();
  const answered = page.waitForResponse("**/oauth/authorize/*");
  await page.getByRole("link", { name: "Open the application" }).click();
  const sent = await (await answered).headerValue("location");
  const code = new URL(sent ?? "").searchParams.get("code") ?? "";
  const tokens = await page.request.post("/oauth/token", {
    form: agent.exchanging(code),
  });
  expect(tokens.status()).toBe(200);
  return tokens.json();
}

test("someone finds the applications they allowed, revokes one, and it can do nothing more", async ({
  page,
}, { project }) => {
  await signInAs(page, `agents-${project.name}@example.com`);
  await page.getByRole("link", { name: "Applications" }).click();
  await expect(
    page.getByText("No application can use draftbox for you."),
  ).toBeVisible();
  await capture(page, "connected-agents-none");

  const agent = agentOpenedAt(REDIRECT);
  const { refresh_token } = await allow(page, agent);
  await allow(
    page,
    agentOpenedAt(
      "com.example.notes:/callback",
      "The assistant that writes the notes of every meeting, draws them as pages and sends them to the team",
    ),
  );
  // Of the same name, on the same host.
  await allow(page, agentOpenedAt("com.example.other:/callback"));
  await page.goto("/");
  await page.getByRole("link", { name: "Applications" }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(3);
  await capture(page, "connected-agents");

  await page.getByLabel(`Revoke access: ${MINE}`).click();
  await expect(
    page.getByText("It loses its access at once").filter({ visible: true }),
  ).toHaveCount(1);
  await capture(page, "connected-agents-revoking");
  await page.getByRole("button", { name: `Revoke ${MINE}` }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByLabel(`Revoke access: ${MINE}`)).toBeHidden();
  await capture(page, "connected-agents-revoked");
  // A second view of what was stored: the agent gets no more tokens.
  const refreshed = await page.request.post("/oauth/token", {
    form: agent.refreshing(refresh_token),
  });
  expect(refreshed.status()).toBe(400);
  expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" });
});
