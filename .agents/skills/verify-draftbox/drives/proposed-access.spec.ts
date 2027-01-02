import { expect, type Page, test } from "@playwright/test";
import { agentOpenedAt, proposedBy } from "../../../../e2e/agent.ts";
import { prove } from "../../../../e2e/identity.ts";
import { allow, capture, deleteSpace, OWNER, signInAs } from "../drive.ts";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

// As long as an address that an agent proposes may be.
const LONG = `${"jo.long-and-hard-to-read".padEnd(45, "-of-many-letters")}@studio.example.com`;

test("an owner checks the address that an agent proposes, gives it access or refuses, and another account finds nothing there", async ({
  page,
  browser,
}, testInfo) => {
  await signInAs(page, OWNER);
  const agent = agentOpenedAt(`com.example.${testInfo.project.name}:/callback`);
  const { access_token } = await allow(page, agent);
  await page.goto("/spaces/new");
  await page.getByLabel("Name").fill(`Proposed on a ${testInfo.project.name}`);
  await page.getByRole("button", { name: "Create the space" }).click();
  await expect(heading(page)).toHaveText(/^Proposed on/);
  const space = page.url();
  await page.getByRole("link", { name: "Add a prototype" }).click();
  await page.getByLabel("Name").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  await expect(heading(page)).toHaveText("Landing page");
  const home = page.url();
  const prototype = home.split("/").at(-1) ?? "";
  const proposed = (email: string) =>
    proposedBy(page.request, access_token, { prototype, email });
  const give = page.getByRole("button", { name: "Give access" });

  const link = await proposed("guest@client.example");
  const again = await proposed("guest@client.example");
  await page.goto(link);
  await expect(heading(page)).toHaveText("Give access to this person?");
  await expect(page.getByText("guest@client.example")).toBeVisible();
  await expect(
    page.getByText("First address at client.example in this space."),
  ).toBeVisible();
  await expect(give).not.toBeFocused();
  await capture(page, "proposal-first-at-domain");

  // Whoever has the link and another account learns nothing, and leaves the
  // question as it was.
  const context = await browser.newContext(testInfo.project.use);
  const other = await context.newPage();
  await other.goto(link);
  await prove(other, "stranger@example.com");
  await expect(heading(other)).toHaveText(
    "Nothing to confirm here with this account",
  );
  await expect(other.getByRole("main")).not.toContainText(
    "guest@client.example",
  );
  await capture(other, "proposal-other-account");
  await context.close();

  await page.reload();
  await give.click();
  await expect(page.getByRole("region")).toContainText(
    "guest@client.example can open this prototype as soon as",
  );
  await capture(page, "proposal-confirmed");
  await page.goto(link);
  await expect(heading(page)).toHaveText(
    "Nothing to confirm here with this account",
  );
  await capture(page, "proposal-over");

  // Proposed twice, and given once meanwhile.
  await page.goto(again);
  await expect(heading(page)).toHaveText("This person already has access");
  await expect(give).toHaveCount(0);
  await capture(page, "proposal-has-access");
  await page.getByRole("link", { name: "See the prototype" }).click();
  await expect(page).toHaveURL(home);

  await page.goto(await proposed(LONG));
  await expect(heading(page)).toHaveText("Give access to this person?");
  await capture(page, "proposal-long-address");
  await page.getByRole("button", { name: "Refuse" }).click();
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("main")).not.toContainText(LONG);
  await capture(page, "proposal-refused");

  await deleteSpace(page, space);
});
