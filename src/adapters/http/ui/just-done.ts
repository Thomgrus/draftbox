// What someone just did, told once by the page it was done on. The address
// of the page says nothing of it: an e-mail address would stay in the
// history of the browser and in the logs on the way, a link from elsewhere
// could have the page tell what never happened, and each reading of the
// page would tell it again. A cookie carries it to the next page instead.
import { serialize } from "hono/utils/cookie";
import { z } from "zod";
import { type Email, parseEmail } from "../../../domain/email.ts";

// Whose access was just given or taken back.
export type JustDone = {
  readonly did: "gave" | "took-back";
  readonly email: Email;
};

// A browser takes a cookie of such a name only from the host itself: no
// other host can plant it.
export const JUST_DONE_COOKIE = "__Host-just-done";

// What names, in an address, where a page tells it: a browser scrolls there
// and has reading start there, with no script.
export const JUST_DONE_ANCHOR = "just-done";

// How long what was done may wait for its page, in seconds.
export const JUST_DONE_KEPT_FOR = 60;

const ATTRIBUTES = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Strict",
} as const;

// Tells the browser to carry what was done to the page at this path.
export function justDoneCookie(path: string, done: JustDone): string {
  const held = new URLSearchParams({ path, ...done });
  return serialize(JUST_DONE_COOKIE, held.toString(), {
    ...ATTRIBUTES,
    maxAge: JUST_DONE_KEPT_FOR,
  });
}

// Tells the browser to forget it, once told.
export const NOTHING_JUST_DONE = serialize(JUST_DONE_COOKIE, "", {
  path: "/",
  secure: true,
  maxAge: 0,
});

const Held = z.object({
  path: z.string(),
  did: z.enum(["gave", "took-back"]),
  email: z.string(),
});

// What the value of the cookie says was done on the page at this path, if
// it says anything of it.
export function justDoneOn(path: string, value: string): JustDone | undefined {
  const held = Held.safeParse(Object.fromEntries(new URLSearchParams(value)));
  if (!held.success || held.data.path !== path) return undefined;
  const email = parseEmail(held.data.email);
  return email.ok ? { did: held.data.did, email: email.value } : undefined;
}
