// The scroll of the home page, which folds what it draws.
import { expect, type Page } from "@playwright/test";

// Scrolls the page to a part of its whole scroll, from 0 to 1, and waits for
// what the scroll moves to be there too: a browser moves it at its next
// frame, or at one after.
export async function scrollTo(page: Page, part: number) {
  await page.locator("html").evaluate((html, at) => {
    const view = html.ownerDocument.defaultView;
    view.scrollTo(0, (html.scrollHeight - view.innerHeight) * at);
  }, part);
  const late = () =>
    page.locator(".story").evaluate((story) => {
      const { defaultView: view } = story.ownerDocument;
      const scrolled = view.scrollY / (story.offsetHeight - view.innerHeight);
      const [moved] = story.querySelector(".words")?.getAnimations() ?? [];
      const progress = moved?.effect?.getComputedTiming().progress ?? -1;
      return Math.abs(Math.min(scrolled, 1) - progress);
    });
  await expect.poll(late, { intervals: [10] }).toBeLessThan(0.002);
}
