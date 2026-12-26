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

export const spacesTitle = { en: "Spaces", fr: "Espaces" } satisfies Message;

export const mySpaces = {
  en: "My spaces",
  fr: "Mes espaces",
} satisfies Message;

export const sharedWithMe = {
  en: "Shared with me",
  fr: "Partagés avec moi",
} satisfies Message;

export const noSpaces = {
  en: "You have no space yet.",
  fr: "Vous n’avez pas encore d’espace.",
} satisfies Message;

// day is a day as the language the message is read in writes it.
export const createdOn = (day: string) =>
  ({
    en: `Created on ${day}`,
    fr: `Créé le ${day}`,
  }) satisfies Message;

export const createSpaceTitle = {
  en: "Create a space",
  fr: "Créer un espace",
} satisfies Message;

export const spaceName = { en: "Name", fr: "Nom" } satisfies Message;

export const createSpace = {
  en: "Create the space",
  fr: "Créer l’espace",
} satisfies Message;

export const errorIn = (title: Message) =>
  ({
    en: `Error: ${title.en}`,
    fr: `Erreur : ${title.fr}`,
  }) satisfies Message;

export const problemTitle = {
  en: "There is a problem",
  fr: "Il y a un problème",
} satisfies Message;

export const invalidSpaceName = (longest: number) =>
  ({
    en: `Enter a name of 1 to ${longest} characters, without control characters such as tabs or line breaks.`,
    fr: `Saisissez un nom de 1 à ${longest} caractères, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.`,
  }) satisfies Message;

export const tooManySpaces = (most: number) =>
  ({
    en: `You already own ${most} spaces, the most one may.`,
    fr: `Vous possédez déjà ${most} espaces, le maximum autorisé.`,
  }) satisfies Message;

export const spaceNotCreated = {
  en: "The space could not be created. Try again.",
  fr: "L’espace n’a pas pu être créé. Réessayez.",
} satisfies Message;

export const mayNotCreate = {
  en: "You may not create spaces here.",
  fr: "Vous ne pouvez pas créer d’espace ici.",
} satisfies Message;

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

// A text that is someone's own, the same in every language.
export const verbatim = (text: string) =>
  ({ en: text, fr: text }) satisfies Message;

export const allSpaces = {
  en: "All spaces",
  fr: "Tous les espaces",
} satisfies Message;

export const prototypesTitle = {
  en: "Prototypes",
  fr: "Prototypes",
} satisfies Message;

export const noPrototypes = {
  en: "This space has no prototype yet.",
  fr: "Cet espace n’a pas encore de prototype.",
} satisfies Message;

export const addPrototypeTitle = {
  en: "Add a prototype",
  fr: "Ajouter un prototype",
} satisfies Message;

export const prototypeLabel = { en: "Label", fr: "Libellé" } satisfies Message;

export const addPrototype = {
  en: "Add the prototype",
  fr: "Ajouter le prototype",
} satisfies Message;

export const invalidPrototypeLabel = (longest: number) =>
  ({
    en: `Enter a label of 1 to ${longest} characters, without control characters such as tabs or line breaks.`,
    fr: `Saisissez un libellé de 1 à ${longest} caractères, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.`,
  }) satisfies Message;

export const tooManyPrototypes = (most: number) =>
  ({
    en: `This space already holds ${most} prototypes, the most one may.`,
    fr: `Cet espace contient déjà ${most} prototypes, le maximum autorisé.`,
  }) satisfies Message;

export const prototypeNotAdded = {
  en: "The prototype could not be added. Try again.",
  fr: "Le prototype n’a pas pu être ajouté. Réessayez.",
} satisfies Message;

export const open = { en: "Open", fr: "Ouvrir" } satisfies Message;

// What a link to the site of a prototype is called by a screen reader,
// which reads the links apart from their lines.
export const openPrototypeNamed = (label: string) =>
  ({
    en: `Open ${label}`,
    fr: `Ouvrir ${label}`,
  }) satisfies Message;

export const openPrototype = {
  en: "Open the prototype",
  fr: "Ouvrir le prototype",
} satisfies Message;

export const prototypeAddress = {
  en: "Address",
  fr: "Adresse",
} satisfies Message;

export const versionsTitle = {
  en: "Versions",
  fr: "Versions",
} satisfies Message;

export const noVersions = {
  en: "No version is published yet.",
  fr: "Aucune version n’est encore publiée.",
} satisfies Message;

export const versionNumber = {
  en: "Version",
  fr: "Version",
} satisfies Message;

export const versionPublished = {
  en: "Published",
  fr: "Publication",
} satisfies Message;

export const versionFiles = { en: "Files", fr: "Fichiers" } satisfies Message;

export const versionSize = { en: "Size", fr: "Taille" } satisfies Message;

// most is how many versions a prototype keeps.
export const versionsKept = (most: number) =>
  ({
    en: `A prototype keeps its latest ${most} versions. Publishing a new one then removes the oldest.`,
    fr: `Un prototype garde ses ${most} dernières versions. En publier une nouvelle supprime alors la plus ancienne.`,
  }) satisfies Message;

export const prototypeViewers = {
  en: "Shared on its own with",
  fr: "Partagé séparément avec",
} satisfies Message;

export const noPrototypeViewers = {
  en: "It is shared with nobody on its own.",
  fr: "Il n’est partagé séparément avec personne.",
} satisfies Message;

export const spaceViewersSeeIt = {
  en: "Everyone who views the whole space sees it too.",
  fr: "Les personnes qui voient tout l’espace le voient aussi.",
} satisfies Message;

export const manageAccess = {
  en: "Manage access",
  fr: "Gérer les accès",
} satisfies Message;

export const deletePrototypeTitle = (label: string) =>
  ({
    en: `Delete ${label}?`,
    fr: `Supprimer ${label} ?`,
  }) satisfies Message;

// address is where the site of the prototype is.
export const deletionLoses = (address: string) =>
  ({
    en: `Its versions and its files are deleted, and ${address} stops answering, for you and for everyone it is shared with.`,
    fr: `Ses versions et ses fichiers sont supprimés, et ${address} ne répond plus, pour vous comme pour les personnes avec qui il est partagé.`,
  }) satisfies Message;

export const deletionIsFinal = {
  en: "This cannot be undone.",
  fr: "Cette action est définitive.",
} satisfies Message;

export const deletePrototype = {
  en: "Delete the prototype",
  fr: "Supprimer le prototype",
} satisfies Message;

export const cancel = { en: "Cancel", fr: "Annuler" } satisfies Message;

// name is what is gone back to: a space or a prototype.
export const backTo = (name: string) =>
  ({
    en: `Back to ${name}`,
    fr: `Retour à ${name}`,
  }) satisfies Message;

export const spaceSections = {
  en: "Sections of the space",
  fr: "Sections de l’espace",
} satisfies Message;

export const accessTitle = { en: "Access", fr: "Accès" } satisfies Message;

// The title of the page of the access of a space.
export const accessOf = (space: string) =>
  ({
    en: `Access · ${space}`,
    fr: `Accès · ${space}`,
  }) satisfies Message;

export const spaceViewers = {
  en: "People who view the whole space",
  fr: "Personnes qui voient tout l’espace",
} satisfies Message;

export const noSpaceViewers = {
  en: "Nobody but you views the whole space.",
  fr: "Personne d’autre que vous ne voit tout l’espace.",
} satisfies Message;

export const sharedPrototypes = {
  en: "Prototypes shared on their own",
  fr: "Prototypes partagés séparément",
} satisfies Message;

export const remove = { en: "Remove", fr: "Retirer" } satisfies Message;

// What a button that takes back someone's access to the whole space is
// called by a screen reader, which reads the buttons apart from their lines.
export const removeFromSpace = (email: string) =>
  ({
    en: `Remove ${email} from the whole space`,
    fr: `Retirer ${email} de tout l’espace`,
  }) satisfies Message;

// The same for the share of one prototype, told by its label.
export const removeFromPrototype = (email: string, label: string) =>
  ({
    en: `Remove ${email} from ${label}`,
    fr: `Retirer ${email} de ${label}`,
  }) satisfies Message;

export const giveAccessTitle = {
  en: "Give access to the whole space",
  fr: "Donner accès à tout l’espace",
} satisfies Message;

export const passSpaceOn = {
  en: "draftbox sends no e-mail: once you give access, tell the person yourself where to find the space.",
  fr: "draftbox n’envoie aucun e-mail : une fois l’accès donné, dites vous-même à la personne où trouver l’espace.",
} satisfies Message;

export const giveAccessToPrototypeTitle = {
  en: "Give access to this prototype alone",
  fr: "Donner accès à ce seul prototype",
} satisfies Message;

export const passPrototypeOn = {
  en: "draftbox sends no e-mail: once you give access, send the person the address of the prototype yourself.",
  fr: "draftbox n’envoie aucun e-mail : une fois l’accès donné, envoyez vous-même l’adresse du prototype à la personne.",
} satisfies Message;

export const emailAddress = {
  en: "E-mail address",
  fr: "Adresse e-mail",
} satisfies Message;

export const giveAccess = {
  en: "Give access",
  fr: "Donner l’accès",
} satisfies Message;

export const invalidEmail = {
  en: "Enter an e-mail address, like name@example.com.",
  fr: "Saisissez une adresse e-mail, comme nom@example.com.",
} satisfies Message;

export const ownAddress = {
  en: "This is your own address: the space is yours, and you view all of it.",
  fr: "C’est votre propre adresse : l’espace est à vous, et vous le voyez en entier.",
} satisfies Message;

export const tooManyGrants = (most: number) =>
  ({
    en: `This space already gives ${most} accesses, the most one may.`,
    fr: `Cet espace donne déjà ${most} accès, le maximum autorisé.`,
  }) satisfies Message;

export const settingsTitle = {
  en: "Settings",
  fr: "Réglages",
} satisfies Message;

// The title of the page of the settings of a space.
export const settingsOf = (space: string) =>
  ({
    en: `Settings · ${space}`,
    fr: `Réglages · ${space}`,
  }) satisfies Message;

export const renameSpaceTitle = {
  en: "Rename the space",
  fr: "Renommer l’espace",
} satisfies Message;

export const renameSpace = { en: "Rename", fr: "Renommer" } satisfies Message;

export const deleteSpace = {
  en: "Delete the space",
  fr: "Supprimer l’espace",
} satisfies Message;

export const deleteSpaceTitle = (space: string) =>
  ({
    en: `Delete the space ${space}?`,
    fr: `Supprimer l’espace ${space} ?`,
  }) satisfies Message;

// count is how many prototypes the space holds.
export const spaceDeletionLoses = (count: number) => {
  if (count === 0) {
    return {
      en: "The space holds no prototype.",
      fr: "L’espace ne contient aucun prototype.",
    } satisfies Message;
  }
  if (count === 1) {
    return {
      en: "Its only prototype is deleted with it, and its address stops answering, for you and for everyone it is shared with.",
      fr: "Son seul prototype est supprimé avec lui, et son adresse ne répond plus, pour vous comme pour les personnes avec qui il est partagé.",
    } satisfies Message;
  }
  return {
    en: `Its ${count} prototypes are deleted with it, and their addresses stop answering, for you and for everyone they are shared with.`,
    fr: `Ses ${count} prototypes sont supprimés avec lui, et leurs adresses ne répondent plus, pour vous comme pour les personnes avec qui ils sont partagés.`,
  } satisfies Message;
};

export const spaceDeletionLocks = {
  en: "Everyone you let into the space loses access to it.",
  fr: "Les personnes à qui vous avez ouvert l’espace perdent leur accès.",
} satisfies Message;

export const backToSettings = {
  en: "Back to the settings",
  fr: "Retour aux réglages",
} satisfies Message;
