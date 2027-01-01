import { serialize } from "hono/utils/cookie";

// The languages the pages are written in. The first is the one read by who
// asks for none of them.
export const LANGUAGES = ["en", "fr"] as const;
export type Language = (typeof LANGUAGES)[number];

// The looks someone may choose over the one their system asks for.
const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

// What someone may ask for: one of the looks, or the one of their system.
export const LOOKS = ["system", ...THEMES] as const;
export type Look = (typeof LOOKS)[number];

// A browser takes a cookie of such a name only from the host itself, over
// an encrypted connection.
export const LANGUAGE_COOKIE = "__Host-language";
export const THEME_COOKIE = "__Host-theme";

// How long a browser keeps what someone chose, in seconds: a year.
export const PREFERENCES_KEPT_FOR = 365 * 24 * 60 * 60;

// Sent when a link followed elsewhere brings the browser here, so that
// the first page is already as chosen.
const KEPT = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Lax",
  maxAge: PREFERENCES_KEPT_FOR,
} as const;

// Tells the browser to keep the language someone chose.
export function languageCookie(language: Language): string {
  return serialize(LANGUAGE_COOKIE, language, KEPT);
}

// Tells the browser to keep the look someone chose, or to forget it when
// they go back to the one their system asks for.
export function themeCookie(theme: Look): string {
  return theme === "system"
    ? serialize(THEME_COOKIE, "", { path: "/", secure: true, maxAge: 0 })
    : serialize(THEME_COOKIE, theme, KEPT);
}

// The look a kept value stands for, if it stands for one.
export function themeOf(kept: string | undefined): Theme | undefined {
  return THEMES.find((theme) => theme === kept);
}

// The language a detected one stands for.
export function languageOf(detected: string): Language {
  return LANGUAGES.find((language) => language === detected) ?? LANGUAGES[0];
}
