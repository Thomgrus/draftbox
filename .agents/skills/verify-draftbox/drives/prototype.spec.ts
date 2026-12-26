import { expect, test } from "@playwright/test";
import { fileOf, publishVersion } from "../../../../e2e/publishing.ts";
import { capture, OWNER, signInAs } from "../drive.ts";
import { APP } from "../playwright.config.ts";

test("an owner finds the address, the versions and the shares of a prototype on its page", async ({
  page,
}, { project }) => {
  await signInAs(page, OWNER);
  await page.getByLabel("Name").fill(`Releases on a ${project.name}`);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByLabel("Label").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();

  await page.getByRole("link", { name: "Landing page", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Landing page",
  );
  await expect(page.getByText("No version is published yet.")).toBeVisible();
  await expect(
    page.getByText("It is shared with nobody on its own."),
  ).toBeVisible();
  await capture(page, "prototype-empty");

  // One click on the address selects all of it, and it is where the link
  // leads.
  const address = page.locator("code");
  await address.click();
  const selected = await page.evaluate(() => String(getSelection()));
  expect(selected).toBe(await address.textContent());
  await expect(
    page.getByRole("link", { name: "Open the prototype" }),
  ).toHaveAttribute("href", selected);

  // Only the API publishes: setup. Its address is the one of the page,
  // under /api.
  const { pathname } = new URL(page.url());
  const id = pathname.slice(pathname.lastIndexOf("/") + 1);
  const index = fileOf("index.html", "<!doctype html><h1>Landing</h1>");
  const style = fileOf("style.css", "h1 { color: teal; }\n".repeat(100));
  const hero = fileOf("hero.svg", `<svg>${" ".repeat(1_500_000)}</svg>`);
  // The oldest has three files and the newest one: neither row has its
  // number as its count.
  for (const files of [[index, style, hero], [index, style], [index]]) {
    await publishVersion(page.context(), APP, { id }, files);
  }
  await page.reload();

  const rows = page.getByRole("row");
  // A row of headers, then the newest version first.
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1).getByRole("rowheader")).toHaveText("3");
  await expect(rows.nth(1)).toContainText("31 bytes");
  await expect(rows.nth(3).getByRole("rowheader")).toHaveText("1");
  await expect(rows.nth(3)).toContainText("1.5 MB");

  // The owner's own address is none to share with.
  const field = page.getByLabel("E-mail address");
  await field.fill("owner@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByRole("region")).toBeFocused();
  await expect(field).toHaveValue("owner@example.com");
  await capture(page, "prototype-share-refused");

  for (const email of ["reviewer@example.com", "a.long.address@example.org"]) {
    await field.fill(email);
    await page.getByRole("button", { name: "Give access" }).click();
    await expect(
      page.getByRole("button", { name: `Remove ${email} from Landing page` }),
    ).toBeVisible();
  }
  await capture(page, "prototype");

  await page
    .getByRole("button", {
      name: "Remove reviewer@example.com from Landing page",
    })
    .click();
  await expect(page.getByText("reviewer@example.com")).toHaveCount(0);

  // A second view of what was stored: the access of the space, whose
  // share leads back here.
  await page.getByRole("link", { name: "Manage access" }).click();
  await expect(page.getByText("a.long.address@example.org")).toBeVisible();
  await expect(page.getByText("reviewer@example.com")).toHaveCount(0);
  await capture(page, "space-access-shares");
  await page.getByRole("link", { name: "Landing page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Landing page",
  );
});
