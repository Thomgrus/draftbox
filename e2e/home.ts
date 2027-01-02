// The scroll of the home page, which folds what it draws.
import type { Page } from "@playwright/test";

// Scrolls the page to a part of its whole scroll, from 0 to 1, and waits for
// what the scroll moves to be drawn there.
export async function scrollTo(page: Page, part: number) {
  await page.locator("html").evaluate(async (html, at) => {
    const view = html.ownerDocument.defaultView;
    view.scrollTo(0, (html.scrollHeight - view.innerHeight) * at);
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise((resolve) => view.requestAnimationFrame(resolve));
    }
  }, part);
}
