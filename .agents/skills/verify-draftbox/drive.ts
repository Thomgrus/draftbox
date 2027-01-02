// What a drive of the application is written with.
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { agentOpenedAt } from "../../../e2e/agent.ts";
import { prove } from "../../../e2e/identity.ts";

// Where the proof of a drive is kept. Nothing empties it.
const EVIDENCE = ".dev/evidence";

// The only address that may create spaces on the application of a drive.
export const OWNER = "owner@example.com";

// Signs someone in the way they would: from the home page, through the
// identity provider of this machine, where anyone is who they say.
export async function signInAs(page: Page, email: string) {
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).click();
  await prove(page, email);
  await page.getByLabel(`Account: ${email}`).waitFor();
}

// Has an agent ask who is signed in, who allows, and get its tokens.
export async function allow(
  page: Page,
  agent: ReturnType<typeof agentOpenedAt>,
) {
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

// Deletes a space of who is signed in, at the address of its page, once a
// drive is done with it: those that follow share the application, find what
// it published on the pages of its owner, and have pictures taken of that
// too, of which one run takes ten.
export async function deleteSpace(page: Page, space: string) {
  await page.goto(`${space}/deletion`);
  await page.getByRole("button", { name: "Delete the space" }).click();
  await expect(page).toHaveURL("/");
}

// Keeps what the page shows, all of it or what is on the screen, and what it
// tells a screen reader, under a name and the name of the screen it was
// driven on.
export async function capture(
  page: Page,
  name: string,
  shown: "page" | "screen" = "page",
) {
  const file = `${EVIDENCE}/${name}-${test.info().project.name}`;
  mkdirSync(EVIDENCE, { recursive: true });
  await page.screenshot({
    path: `${file}.png`,
    fullPage: shown === "page",
  });
  writeFileSync(`${file}.yml`, await page.locator("body").ariaSnapshot());
}
