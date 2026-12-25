import type { Email } from "../../../domain/email.ts";
import type { Language } from "./preferences.ts";

// One thing a page says, in each language.
export type Message = Readonly<Record<Language, string>>;

export const skipToContent = {
  en: "Skip to content",
  fr: "Aller au contenu",
} satisfies Message;

export const signIn = { en: "Sign in", fr: "Se connecter" } satisfies Message;

export const signOut = {
  en: "Sign out",
  fr: "Se déconnecter",
} satisfies Message;

export const homeTitle = { en: "Home", fr: "Accueil" } satisfies Message;

export const pitch = {
  en: "Share website prototypes with the people you choose.",
  fr: "Partagez des prototypes de sites web avec les personnes de votre choix.",
} satisfies Message;

export const pitchDetail = {
  en: "Each prototype gets an address of its own, open only to those you invite.",
  fr: "Chaque prototype a sa propre adresse, ouverte aux seules personnes que vous invitez.",
} satisfies Message;

export const signedInAs = (email: Email) =>
  ({
    en: `You are signed in as ${email}.`,
    fr: `Votre session est ouverte en tant que ${email}.`,
  }) satisfies Message;

export const language = { en: "Language", fr: "Langue" } satisfies Message;

export const theme = { en: "Theme", fr: "Thème" } satisfies Message;

export const themeSystem = { en: "System", fr: "Système" } satisfies Message;

export const themeLight = { en: "Light", fr: "Clair" } satisfies Message;

export const themeDark = { en: "Dark", fr: "Sombre" } satisfies Message;

export const notFoundTitle = {
  en: "Page not found",
  fr: "Page introuvable",
} satisfies Message;

export const notFoundDetail = {
  en: "Nothing is at this address, or it is not shared with you.",
  fr: "Il n’y a rien à cette adresse, ou vous n’y avez pas accès.",
} satisfies Message;

export const refusedTitle = {
  en: "Request refused",
  fr: "Demande refusée",
} satisfies Message;

export const refusedDetail = {
  en: "This request did not come from a page of draftbox. Go back and try again.",
  fr: "Cette demande ne vient pas d’une page de draftbox. Revenez en arrière et réessayez.",
} satisfies Message;

export const failedTitle = {
  en: "Something went wrong",
  fr: "Une erreur est survenue",
} satisfies Message;

export const failedDetail = {
  en: "The page could not be shown. Try again in a moment.",
  fr: "La page n’a pas pu être affichée. Réessayez dans un instant.",
} satisfies Message;

export const backHome = {
  en: "Back to the home page",
  fr: "Retour à l’accueil",
} satisfies Message;
