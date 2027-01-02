import type { Email } from "../../../domain/email.ts";
import type { Language } from "./preferences.ts";

// One thing a page says, in each language.
export type Message = Readonly<Record<Language, string>>;

export const skipToContent = {
  en: "Skip to content",
  fr: "Aller au contenu",
} satisfies Message;

export const sections = {
  en: "Sections of draftbox",
  fr: "Sections de draftbox",
} satisfies Message;

export const account = { en: "Account", fr: "Compte" } satisfies Message;

export const accountOf = (email: Email) =>
  ({
    en: `Account: ${email}`,
    fr: `Compte : ${email}`,
  }) satisfies Message;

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

// Where a prototype may be public.
export const pitchDetailPublic = {
  en: "Each prototype gets an address of its own, open only to those you invite, unless you decide otherwise.",
  fr: "Chaque prototype a sa propre adresse, ouverte aux seules personnes que vous invitez, sauf si vous en décidez autrement.",
} satisfies Message;

// What draftbox does, a sentence at a time, as the home page tells it to the
// owner of a space, who alone publishes there and opens it to others: someone
// let into it only looks.
export const homePublished = {
  en: "Publish the folder of a site in a space of yours, or let an AI agent you have allowed do it for you.",
  fr: "Publiez le dossier d’un site dans un de vos espaces, ou laissez un agent IA que vous avez autorisé le faire pour vous.",
} satisfies Message;

export const homeAddressed = {
  en: "The site has an address of its own, the same for every version. It stays closed until you open it to someone.",
  fr: "Le site a sa propre adresse, la même à chaque version. Il reste fermé tant que vous ne l’ouvrez à personne.",
} satisfies Message;

export const homeOpened = {
  en: "It opens to the people you invite. An agent can propose to share it, and you are the one who confirms.",
  fr: "Il s’ouvre aux personnes que vous invitez. Un agent peut proposer de le partager, et c’est vous qui confirmez.",
} satisfies Message;

// Where a prototype may be public.
export const homeOpenedPublic = {
  en: "It opens to the people you invite or, if you wish, to anyone who has its link. An agent can propose to share it, and you are the one who confirms.",
  fr: "Il s’ouvre aux personnes que vous invitez ou, si vous le voulez, à toute personne qui a son lien. Un agent peut proposer de le partager, et c’est vous qui confirmez.",
} satisfies Message;

export const homeScroll = {
  en: "Scroll to fold the sheet",
  fr: "Faites défiler pour plier la feuille",
} satisfies Message;

// The title of the site that is drawn on the home page.
export const homeSite = { en: "Greenhouse", fr: "La serre" } satisfies Message;

export const spacesTitle = { en: "Spaces", fr: "Espaces" } satisfies Message;

export const mySpaces = {
  en: "My spaces",
  fr: "Mes espaces",
} satisfies Message;

export const sharedWithMe = {
  en: "Shared with me",
  fr: "Partagés avec moi",
} satisfies Message;

// What keeps someone from finding here what they came for: email is the
// address they signed in with.
export const nothingShared = (email: Email) =>
  ({
    en: `Nothing is shared with ${email}.`,
    fr: `Rien n’est partagé avec ${email}.`,
  }) satisfies Message;

export const askWhoSentTheLink = {
  en: "If you were sent a link, ask the person who sent it which e-mail address they gave access to.",
  fr: "Si vous avez reçu un lien, demandez à la personne qui l’a envoyé à quelle adresse e-mail elle a donné accès.",
} satisfies Message;

export const noSpaces = {
  en: "You have no space yet.",
  fr: "Vous n’avez pas encore d’espace.",
} satisfies Message;

// Before a day, which is then that of the last publication.
export const publishedOn = {
  en: "Published on",
  fr: "Publié le",
} satisfies Message;

export const emptySpace = { en: "Empty", fr: "Vide" } satisfies Message;

// count is how many prototypes of a space someone can view, one at least.
export const prototypeCount = (count: number) => {
  const counted = count === 1 ? "1 prototype" : `${count} prototypes`;
  return { en: counted, fr: counted } satisfies Message;
};

export const prototypesUnpublished = (count: number) => {
  const counted = prototypeCount(count);
  return {
    en: `${counted.en}, nothing published`,
    fr: `${counted.fr}, rien de publié`,
  } satisfies Message;
};

// On a prototype that anyone who has its link opens.
export const publicMark = { en: "Public", fr: "Public" } satisfies Message;

// On a space, how many of its prototypes are.
export const publicCount = (count: number) =>
  ({
    en: `${count} public`,
    fr: count === 1 ? "1 public" : `${count} publics`,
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

export const missingSpaceName = {
  en: "Enter a name for the space.",
  fr: "Saisissez un nom pour l’espace.",
} satisfies Message;

export const invalidSpaceName = (longest: number) =>
  ({
    en: `Enter a name of 1 to ${longest} characters, at least one of them visible, without control characters such as tabs or line breaks.`,
    fr: `Saisissez un nom de 1 à ${longest} caractères, dont au moins un visible, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.`,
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

export const formFailedDetail = {
  en: "What you sent may have been saved, or not. Go back and reload the page to see, before you send it again.",
  fr: "Ce que vous avez envoyé a peut-être été enregistré, ou pas. Revenez en arrière et rechargez la page pour le voir, avant de le renvoyer.",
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

export const nothingPublished = {
  en: "Nothing published",
  fr: "Rien de publié",
} satisfies Message;

export const versionNumbered = (number: number) =>
  ({
    en: `Version ${number}`,
    fr: `Version ${number}`,
  }) satisfies Message;

export const addPrototypeTitle = {
  en: "Add a prototype",
  fr: "Ajouter un prototype",
} satisfies Message;

export const prototypeLabel = { en: "Name", fr: "Nom" } satisfies Message;

export const addPrototype = {
  en: "Add the prototype",
  fr: "Ajouter le prototype",
} satisfies Message;

export const missingPrototypeLabel = {
  en: "Enter a name for the prototype.",
  fr: "Saisissez un nom pour le prototype.",
} satisfies Message;

export const invalidPrototypeLabel = (longest: number) =>
  ({
    en: `Enter a name of 1 to ${longest} characters, at least one of them visible, without control characters such as tabs or line breaks.`,
    fr: `Saisissez un nom de 1 à ${longest} caractères, dont au moins un visible, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.`,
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

export const copyAddress = {
  en: "Copy the address",
  fr: "Copier l’adresse",
} satisfies Message;

export const addressCopied = {
  en: "Address copied.",
  fr: "Adresse copiée.",
} satisfies Message;

export const addressNotCopied = {
  en: "The address could not be copied. Select it, and copy it yourself.",
  fr: "L’adresse n’a pas pu être copiée. Sélectionnez-la, et copiez-la vous-même.",
} satisfies Message;

export const versionsTitle = {
  en: "Versions",
  fr: "Versions",
} satisfies Message;

export const noVersions = {
  en: "No version is published yet: this address has nothing to show.",
  fr: "Aucune version n’est encore publiée : cette adresse n’a rien à montrer.",
} satisfies Message;

export const versionNumber = (version: number) =>
  ({
    en: `Version ${version}`,
    fr: `Version ${version}`,
  }) satisfies Message;

// What is said once a version is published, for as long as it is the latest.
export const versionOnline = (version: number) =>
  ({
    en: `Version ${version} is online.`,
    fr: `La version ${version} est en ligne.`,
  }) satisfies Message;

// count is how many versions come before those that are shown.
export const earlierVersions = (count: number) =>
  (count === 1
    ? { en: "See the earlier version", fr: "Voir la version précédente" }
    : {
        en: `See the ${count} earlier versions`,
        fr: `Voir les ${count} versions précédentes`,
      }) satisfies Message;

// most is how many versions a prototype keeps.
export const versionsKept = (most: number) =>
  ({
    en: `A prototype keeps its latest ${most} versions. Publishing a new one then removes the oldest.`,
    fr: `Un prototype garde ses ${most} dernières versions. En publier une nouvelle supprime alors la plus ancienne.`,
  }) satisfies Message;

export const prototypeViewers = {
  en: "Who can open this prototype",
  fr: "Qui peut ouvrir ce prototype",
} satisfies Message;

export const noPrototypeViewers = {
  en: "Nobody but you can open it.",
  fr: "Personne d’autre que vous ne peut l’ouvrir.",
} satisfies Message;

// count is how many people see the whole space, its owner apart.
export const spaceViewersSeeIt = (count: number) =>
  (count === 1
    ? {
        en: "The person who sees the whole space can open it too.",
        fr: "La personne qui voit tout l’espace peut l’ouvrir aussi.",
      }
    : {
        en: `The ${count} people who see the whole space can open it too.`,
        fr: `Les ${count} personnes qui voient tout l’espace peuvent l’ouvrir aussi.`,
      }) satisfies Message;

export const manageAccess = {
  en: "Access to the space",
  fr: "Accès à l’espace",
} satisfies Message;

export const deletePrototypeTitle = (label: string) =>
  ({
    en: `Delete ${label}?`,
    fr: `Supprimer ${label} ?`,
  }) satisfies Message;

// address is where the site of the prototype is.
export const deletionLoses = (address: string) =>
  ({
    en: `Its versions and its files are deleted, and ${address} stops answering, for you and for everyone else.`,
    fr: `Ses versions et ses fichiers sont supprimés, et ${address} ne répond plus, pour vous comme pour toute autre personne.`,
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
  en: "Who sees the whole space",
  fr: "Qui voit tout l’espace",
} satisfies Message;

export const noSpaceViewers = {
  en: "Nobody but you sees the whole space.",
  fr: "Personne d’autre que vous ne voit tout l’espace.",
} satisfies Message;

export const sharedPrototypes = {
  en: "Who can open a single prototype",
  fr: "Qui peut ouvrir un seul prototype",
} satisfies Message;

// Before the prototypes that are public.
export const anyoneCanOpen = {
  en: "Anyone who has the link can open",
  fr: "Toute personne qui a le lien peut ouvrir",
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

// The messages below say what was just done, after the address of whom it
// was done to.
export const canOpen = {
  en: "can open this prototype. draftbox sends no e-mail: send them this address.",
  fr: "peut ouvrir ce prototype. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
} satisfies Message;

export const canOpenLater = {
  en: "can open this prototype as soon as a version is published. draftbox sends no e-mail: send them this address.",
  fr: "pourra ouvrir ce prototype dès qu’une version sera publiée. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
} satisfies Message;

export const canOpenNoMore = {
  en: "can no longer open this prototype.",
  fr: "ne peut plus ouvrir ce prototype.",
} satisfies Message;

export const canOpenByLink = {
  en: "no longer has an access of their own, but can still open this prototype, as anyone who has its link can.",
  fr: "n’a plus d’accès à part, mais peut encore ouvrir ce prototype, comme toute personne qui a son lien.",
} satisfies Message;

export const canOpenStill = {
  en: "no longer has an access of their own, but can still open this prototype, as they see the whole space.",
  fr: "n’a plus d’accès à part, mais peut encore ouvrir ce prototype, car cette personne voit tout l’espace.",
} satisfies Message;

export const seesSpace = {
  en: "sees the whole space. draftbox sends no e-mail: send them this address.",
  fr: "voit tout l’espace. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
} satisfies Message;

export const seesSpaceNoMore = {
  en: "no longer sees the whole space.",
  fr: "ne voit plus tout l’espace.",
} satisfies Message;

export const opensSomeStill = {
  en: "no longer sees the whole space, but can still open what is shared with them below.",
  fr: "ne voit plus tout l’espace, mais peut encore ouvrir ce qui est partagé avec cette personne ci-dessous.",
} satisfies Message;

// Whom a prototype opens to, when others than its owner were invited.
export const invitedAlone = {
  en: "Only you and the people invited can open it.",
  fr: "Seules les personnes invitées et vous pouvez l’ouvrir.",
} satisfies Message;

// Leads to the page that asks first.
export const openToAnyone = {
  en: "Open it to anyone who has the link…",
  fr: "L’ouvrir à toute personne qui a le lien…",
} satisfies Message;

// day is the day it was made public, as the language writes it.
export const publicSince = (day: string) =>
  ({
    en: `Anyone who has the link can open it, without signing in, since ${day}.`,
    fr: `Toute personne qui a le lien peut l’ouvrir, sans se connecter, depuis le ${day}.`,
  }) satisfies Message;

export const publicSwitchedOff = (day: string) =>
  ({
    en: `You made it public on ${day}, but public links are now switched off here: only you and the people invited can open it.`,
    fr: `Vous l’avez rendu public le ${day}, mais les liens publics sont désormais désactivés ici : seules les personnes invitées et vous pouvez l’ouvrir.`,
  }) satisfies Message;

export const backToPrivate = {
  en: "Back to private",
  fr: "Repasser en privé",
} satisfies Message;

export const makePublic = {
  en: "Make public",
  fr: "Rendre public",
} satisfies Message;

export const makePublicTitle = (label: string) =>
  ({
    en: `Make ${label} public?`,
    fr: `Rendre ${label} public ?`,
  }) satisfies Message;

// Before the address of the prototype.
export const makePublicOpens = {
  en: "Anyone who has this link will open it, without signing in:",
  fr: "Toute personne qui a ce lien l’ouvrira, sans se connecter :",
} satisfies Message;

export const publicLinkPassedOn = {
  en: "The link can be passed on, and you will not know who opens it. Someone whose access you took back can open it again.",
  fr: "Le lien peut être transmis, et vous ne saurez pas qui l’ouvre. Une personne à qui vous avez retiré l’accès peut de nouveau l’ouvrir.",
} satisfies Message;

export const publicNextVersions = {
  en: "The next versions are public too, as soon as they are published, also when an application publishes them for you.",
  fr: "Les prochaines versions sont publiques aussi, dès leur publication, y compris quand une application les publie pour vous.",
} satisfies Message;

// Before the applications that can.
export const publicPublishers = {
  en: "The applications that can for now:",
  fr: "Les applications qui le peuvent pour l’instant :",
} satisfies Message;

export const publicPublishersRevoke = {
  en: "See them, or revoke one",
  fr: "Les voir, ou en révoquer une",
} satisfies Message;

export const publicSeenStays = {
  en: "You can go back to private at any time. The link then opens it to the people invited alone, but what others saw or copied is not taken back. Made public again, it has the same link.",
  fr: "Vous pouvez repasser en privé à tout moment. Le lien ne l’ouvre alors plus qu’aux personnes invitées, mais ce que d’autres ont vu ou copié n’est pas repris. Rendu public de nouveau, il garde le même lien.",
} satisfies Message;

export const publicSearchEngines = {
  en: "Search engines are asked not to list it, and may not obey.",
  fr: "Il est demandé aux moteurs de recherche de ne pas le référencer, mais ils peuvent ne pas en tenir compte.",
} satisfies Message;

export const alreadyPublicTitle = (label: string) =>
  ({
    en: `${label} is public`,
    fr: `${label} est public`,
  }) satisfies Message;

export const keepPublic = {
  en: "Keep it public",
  fr: "Le laisser public",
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
  en: "This is your own address: the space is yours, and you see all of it.",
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
      en: "Its only prototype is deleted with it, and its address stops answering, for you and for everyone else.",
      fr: "Son seul prototype est supprimé avec lui, et son adresse ne répond plus, pour vous comme pour toute autre personne.",
    } satisfies Message;
  }
  return {
    en: `Its ${count} prototypes are deleted with it, and their addresses stop answering, for you and for everyone else.`,
    fr: `Ses ${count} prototypes sont supprimés avec lui, et leurs adresses ne répondent plus, pour vous comme pour toute autre personne.`,
  } satisfies Message;
};

export const spaceDeletionLocks = {
  en: "Everyone you let into the space loses access to it.",
  fr: "Les personnes à qui vous avez ouvert l’espace perdent leur accès.",
} satisfies Message;

export const publishTitle = {
  en: "Publish a version",
  fr: "Publier une version",
} satisfies Message;

export const publishingNeeds = {
  en: "Publishing from this page takes a browser that runs its script and lets you choose a folder.",
  fr: "Publier depuis cette page demande un navigateur qui exécute son script et permet de choisir un dossier.",
} satisfies Message;

export const siteFolder = {
  en: "Folder of the site",
  fr: "Dossier du site",
} satisfies Message;

// files is how many files a version may have, and each and all a size
// that one file and all of them may have, as the language writes a size.
export const siteFolderHint = (files: number, each: string, all: string) =>
  ({
    en: `Choose the folder of the site, with its index.html file at the root. Everything in it is published, but for the files and folders whose name starts with a dot. At most ${files} files, of ${each} each and ${all} together.`,
    fr: `Choisissez le dossier du site, avec son fichier index.html à la racine. Tout son contenu est publié, sauf les fichiers et dossiers dont le nom commence par un point. Au plus ${files} fichiers, de ${each} chacun et ${all} au total.`,
  }) satisfies Message;

export const publish = { en: "Publish", fr: "Publier" } satisfies Message;

export const publicationProgress = {
  en: "Progress of the publication",
  fr: "Avancement de la publication",
} satisfies Message;

export const readingFiles = {
  en: "Reading the files…",
  fr: "Lecture des fichiers…",
} satisfies Message;

export const sendingFiles = {
  en: "Sending the files…",
  fr: "Envoi des fichiers…",
} satisfies Message;

export const publishingVersion = {
  en: "Publishing the version…",
  fr: "Publication de la version…",
} satisfies Message;

export const versionIsPublished = {
  en: "The version is published.",
  fr: "La version est publiée.",
} satisfies Message;

export const nothingChanged = {
  en: "Nothing changed: the version online already has these very files.",
  fr: "Rien n’a changé : la version en ligne a déjà exactement ces fichiers.",
} satisfies Message;

export const publicationCancelled = {
  en: "Publication cancelled: no version was published.",
  fr: "Publication annulée : aucune version n’a été publiée.",
} satisfies Message;

export const publicationFailed = {
  en: "The application did not answer as expected, and the version is not published. Check your connection and try again.",
  fr: "L’application n’a pas répondu comme attendu, et la version n’est pas publiée. Vérifiez votre connexion et réessayez.",
} satisfies Message;

export const filesUnsent = {
  en: "The storage did not take the files, and the version is not published. Try again; if it fails again, whoever runs this application has to look at its storage.",
  fr: "Le stockage n’a pas accepté les fichiers, et la version n’est pas publiée. Réessayez ; si cela échoue encore, c’est à la personne qui administre cette application de vérifier son stockage.",
} satisfies Message;

export const filesUnreadable = {
  en: "A file of the folder changed since you chose it, or cannot be read. Choose the folder again.",
  fr: "Un fichier du dossier a changé depuis que vous l’avez choisi, ou ne peut pas être lu. Choisissez de nouveau le dossier.",
} satisfies Message;

export const publicationUnknown = {
  en: "The application did not say whether the version is published: it may be, or not. The list of the versions tells.",
  fr: "L’application n’a pas dit si la version est publiée : elle l’est peut-être. La liste des versions le dit.",
} satisfies Message;

export const waitingForRemoval = {
  en: "The application is removing files that this version needs. Waiting to ask it again…",
  fr: "L’application supprime des fichiers dont cette version a besoin. En attente avant de lui redemander…",
} satisfies Message;

export const removalUnderWay = {
  en: "The application is still removing files that this version needs, and the version is not published. Try again later.",
  fr: "L’application est encore en train de supprimer des fichiers dont cette version a besoin, et la version n’est pas publiée. Réessayez plus tard.",
} satisfies Message;

export const noFolderGiven = {
  en: "This browser gave the files without their folder. Publish from a browser that lets you choose a folder.",
  fr: "Ce navigateur a transmis les fichiers sans leur dossier. Publiez depuis un navigateur qui permet de choisir un dossier.",
} satisfies Message;

export const signedOut = {
  en: "Your session has ended. Reload the page to sign in, then publish again.",
  fr: "Votre session a pris fin. Rechargez la page pour vous connecter, puis publiez de nouveau.",
} satisfies Message;

export const prototypeGone = {
  en: "This prototype is no longer here to publish to. Reload the page.",
  fr: "Ce prototype n’est plus là pour y publier. Rechargez la page.",
} satisfies Message;

export const tooManyFiles = (most: number) =>
  ({
    en: `The folder holds more than ${most} files, the most a version may.`,
    fr: `Le dossier contient plus de ${most} fichiers, le maximum pour une version.`,
  }) satisfies Message;

// upTo is a size that is always taken, as the language writes it.
export const fileTooLarge = (upTo: string) =>
  ({
    en: `A file of the folder is too large: each may take up to ${upTo}.`,
    fr: `Un fichier du dossier est trop volumineux : chacun peut faire jusqu’à ${upTo}.`,
  }) satisfies Message;

export const versionTooLarge = (upTo: string) =>
  ({
    en: `The files of the folder are too large together: a version may take up to ${upTo}.`,
    fr: `Les fichiers du dossier sont trop volumineux au total : une version peut faire jusqu’à ${upTo}.`,
  }) satisfies Message;

export const invalidFilePath = (longest: number) =>
  ({
    en: `A file of the folder has a name that an address cannot hold: a question mark, a hash sign, a percent sign, a backslash or a control character in it, or a path of more than ${longest} characters.`,
    fr: `Un fichier du dossier a un nom qu’une adresse ne peut pas porter : un point d’interrogation, un croisillon, un signe pour cent, une barre oblique inverse ou un caractère de contrôle, ou un chemin de plus de ${longest} caractères.`,
  }) satisfies Message;

export const duplicateFilePath = {
  en: "Two files of the folder have the same path once their names are spelled the same way.",
  fr: "Deux fichiers du dossier ont le même chemin une fois leurs noms écrits de la même façon.",
} satisfies Message;

export const missingEntryPage = {
  en: "The folder has no index.html file at its root.",
  fr: "Le dossier n’a pas de fichier index.html à sa racine.",
} satisfies Message;

// Of no name that a client gives itself: one could close a quotation and
// write what draftbox would seem to say.
export const agentRequestTitle = {
  en: "Allow this application?",
  fr: "Autoriser cette application ?",
} satisfies Message;

export const agentName = {
  en: "The name it gives itself",
  fr: "Le nom qu’elle se donne",
} satisfies Message;

export const agentNameUnchecked = {
  en: "Nothing vouches for this name: anyone can choose it.",
  fr: "Rien ne garantit ce nom : n’importe qui peut le choisir.",
} satisfies Message;

export const agentNoName = {
  en: "It gives no name that can be shown.",
  fr: "Elle ne donne aucun nom qui puisse être affiché.",
} satisfies Message;

// Before the address of whoever is asked.
export const agentActsAs = {
  en: "It would act as",
  fr: "Elle agirait en tant que",
} satisfies Message;

export const agentDescribedAt = {
  en: "It is described at",
  fr: "Elle est décrite sur",
} satisfies Message;

export const agentAnswerGoesTo = {
  en: "Your answer goes to",
  fr: "Votre réponse est envoyée à",
} satisfies Message;

// Before the address the answer goes to.
export const agentOnThisComputer = {
  en: "Your answer goes to an application on this computer:",
  fr: "Votre réponse est envoyée à une application sur cet ordinateur :",
} satisfies Message;

export const agentOnThisComputerDetail = {
  en: "Any program running on it could have asked under this name. Allow only if you have just started this yourself.",
  fr: "N’importe quel programme qui y tourne a pu faire cette demande sous ce nom. N’autorisez que si vous venez de la lancer vous-même.",
} satisfies Message;

// Each of these four is before what a client can or cannot do. days is how
// long what a consent gives lasts at most.
export const agentWillDo = (days: number) =>
  ({
    en: `For ${days} days at most, it will be able to`,
    fr: `Pendant ${days} jours au plus, elle pourra`,
  }) satisfies Message;

export const agentWillNotDo = {
  en: "It will not be able to",
  fr: "Elle ne pourra pas",
} satisfies Message;

export const agentsDo = {
  en: "What each can do",
  fr: "Ce que chacune peut faire",
} satisfies Message;

export const agentsDoNot = {
  en: "What none can do",
  fr: "Ce qu’aucune ne peut faire",
} satisfies Message;

// What a client can do, for someone who owns spaces or may create some,
// then for someone who does neither. What they may do can change while the
// client has its access: each tells what it would come to do as well.
export const agentReads = {
  en: "See the spaces and prototypes you can open, yours and those shared with you, and the versions of yours.",
  fr: "Voir les espaces et les prototypes que vous pouvez ouvrir, les vôtres et ceux partagés avec vous, et les versions des vôtres.",
} satisfies Message;

export const agentReadsShared = {
  en: "See the spaces and prototypes you can open: for now, those shared with you.",
  fr: "Voir les espaces et les prototypes que vous pouvez ouvrir : pour l’instant, ceux partagés avec vous.",
} satisfies Message;

// For someone who may create spaces, for someone who only owns some, then
// for someone who does neither.
export const agentPublishes = {
  en: "Create spaces and prototypes, and publish versions in the spaces you own. A new version replaces at once the one that people see.",
  fr: "Créer des espaces et des prototypes, et publier des versions dans vos espaces. Une nouvelle version remplace aussitôt celle que les gens voient.",
} satisfies Message;

export const agentPublishesInOwned = {
  en: "Create prototypes and publish versions in the spaces you own, and create spaces if you are ever allowed to. A new version replaces at once the one that people see.",
  fr: "Créer des prototypes et publier des versions dans vos espaces, et créer des espaces si vous en obtenez un jour le droit. Une nouvelle version remplace aussitôt celle que les gens voient.",
} satisfies Message;

export const agentPublishesNothing = {
  en: "Create and publish, but only once you may yourself: for now, you own no space and may not create any. A new version would replace at once the one that people see.",
  fr: "Créer et publier, mais seulement quand vous en aurez vous-même le droit : pour l’instant, vous n’avez aucun espace à vous et ne pouvez pas en créer. Une nouvelle version remplacerait aussitôt celle que les gens voient.",
} satisfies Message;

// What it can do beside, which shares nothing by itself.
export const agentProposes = {
  en: "Propose to give someone access to one of your prototypes: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
  fr: "Vous proposer de donner à quelqu’un accès à un de vos prototypes : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
} satisfies Message;

// The same to someone who has no prototype of theirs.
export const agentProposesNothing = {
  en: "Propose to give someone access to a prototype, but only once you own one: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
  fr: "Vous proposer de donner à quelqu’un accès à un prototype, mais seulement quand vous en aurez un à vous : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
} satisfies Message;

// What no client can do, whatever it was allowed and for whom.
export const agentNeverShares = {
  en: "Share or delete a space or a prototype: the application can only give you the link to do it yourself.",
  fr: "Partager ou supprimer un espace ou un prototype : l’application peut seulement vous donner le lien pour le faire vous-même.",
} satisfies Message;

// Where a prototype may be public.
export const agentNeverSharesPublic = {
  en: "Share or delete a space or a prototype, or make one public: the application can only give you the link to do it yourself.",
  fr: "Partager ou supprimer un espace ou un prototype, ou rendre un prototype public : l’application peut seulement vous donner le lien pour le faire vous-même.",
} satisfies Message;

export const agentNeverTells = {
  en: "See who a space or a prototype is shared with.",
  fr: "Voir avec qui un espace ou un prototype est partagé.",
} satisfies Message;

export const agentRevocable = {
  en: "If you allow it, you can revoke its access at any time, under Applications.",
  fr: "Si vous l’autorisez, vous pourrez révoquer son accès à tout moment, dans Applications.",
} satisfies Message;

// What the bar of every page calls the page of the clients someone allowed.
export const agentsNav = {
  en: "Applications",
  fr: "Applications",
} satisfies Message;

export const agentsTitle = {
  en: "Connected applications",
  fr: "Applications connectées",
} satisfies Message;

export const agentsDetail = {
  en: "Each application here can use draftbox for you, also after you sign out, until its access ends or you revoke it.",
  fr: "Chaque application de cette page peut utiliser draftbox pour vous, même après votre déconnexion, jusqu’à la fin de son accès ou jusqu’à ce que vous le révoquiez.",
} satisfies Message;

export const agentsNamesUnchecked = {
  en: "An application chooses its name, and nothing vouches for it: go by the address under it.",
  fr: "Une application choisit son nom, et rien ne le garantit : fiez-vous à l’adresse qui le suit.",
} satisfies Message;

export const noAgents = {
  en: "No application can use draftbox for you. One that you allow shows here.",
  fr: "Aucune application ne peut utiliser draftbox pour vous. Celles que vous autorisez s’affichent ici.",
} satisfies Message;

// In the place of the name of a client that gives none that can be shown. A
// client may call itself this: the pages show it unlike any name.
export const agentUnnamed = {
  en: "Unnamed application",
  fr: "Application sans nom",
} satisfies Message;

// Each before a day.
export const agentLastAllowed = {
  en: "Last allowed on",
  fr: "Dernière autorisation le",
} satisfies Message;

export const agentUntil = { en: "until", fr: "jusqu’au" } satisfies Message;

export const revokeAccess = {
  en: "Revoke access",
  fr: "Révoquer l’accès",
} satisfies Message;

// What the two buttons that revoke a client are called by a screen reader,
// which reads the buttons apart from their lines.
export const revokeAccessOf = (client: string) =>
  ({
    en: `Revoke access: ${client}`,
    fr: `Révoquer l’accès : ${client}`,
  }) satisfies Message;

export const revokeNamed = (client: string) =>
  ({
    en: `Revoke ${client}`,
    fr: `Révoquer ${client}`,
  }) satisfies Message;

export const revokeAccessDetail = {
  en: "It loses its access at once, on every device where you connected it. To use it again, connect it again from the application itself.",
  fr: "Elle perd son accès aussitôt, sur tous les appareils où vous l’avez connectée. Pour l’utiliser de nouveau, connectez-la de nouveau depuis l’application elle-même.",
} satisfies Message;

export const revoke = { en: "Revoke", fr: "Révoquer" } satisfies Message;

export const allow = { en: "Allow", fr: "Autoriser" } satisfies Message;

export const refuse = { en: "Refuse", fr: "Refuser" } satisfies Message;

export const goingOnTitle = {
  en: "One moment",
  fr: "Un instant",
} satisfies Message;

export const goingOnDetail = {
  en: "The next page opens by itself. If it does not, go on yourself.",
  fr: "La page suivante s’ouvre d’elle-même. Si ce n’est pas le cas, continuez vous-même.",
} satisfies Message;

export const goOn = { en: "Go on", fr: "Continuer" } satisfies Message;

export const openApplicationTitle = {
  en: "One last step",
  fr: "Dernière étape",
} satisfies Message;

export const openApplicationDetail = {
  en: "The button takes your answer to the application on this computer that asked, and works once. If your browser asks whether to open it, accept. You can then close this page.",
  fr: "Le bouton porte votre réponse à l’application de cet ordinateur qui l’a demandée, et ne marche qu’une fois. Si votre navigateur demande s’il faut l’ouvrir, acceptez. Vous pouvez ensuite fermer cette page.",
} satisfies Message;

export const openApplication = {
  en: "Open the application",
  fr: "Ouvrir l’application",
} satisfies Message;

export const agentRequestOverTitle = {
  en: "This request cannot go on",
  fr: "Cette demande ne peut pas aboutir",
} satisfies Message;

export const agentRequestOverDetail = {
  en: "It is over, it did not start in this browser, or it is for someone else. Go back to the application that sent you here and start again.",
  fr: "Elle est terminée, n’a pas commencé dans ce navigateur, ou s’adresse à quelqu’un d’autre. Retournez dans l’application qui vous a envoyé ici et recommencez.",
} satisfies Message;

export const agentRequestFailedDetail = {
  en: "The application that sent you here asked for something that draftbox cannot answer, the request is over, or something went wrong. Go back to the application and start again.",
  fr: "L’application qui vous a envoyé ici a fait une demande à laquelle draftbox ne peut pas répondre, la demande est terminée, ou une erreur s’est produite. Retournez dans l’application et recommencez.",
} satisfies Message;

// The address of whom is under it, and in no title: that of a page stays in
// the history of the browser.
export const proposalTitle = {
  en: "Give access to this person?",
  fr: "Donner accès à cette personne ?",
} satisfies Message;

export const proposalFirstAtDomain = (domain: string) =>
  ({
    en: `First address at ${domain} in this space.`,
    fr: `Première adresse en ${domain} dans cet espace.`,
  }) satisfies Message;

export const proposalFirstAtDomainDetail = {
  en: "Nobody here has one yet: make sure that this is the domain you mean.",
  fr: "Personne ici n’en a encore : assurez-vous que c’est bien ce domaine.",
} satisfies Message;

// Before what follows the @ of an address.
export const proposalDomain = {
  en: "The domain of this address is",
  fr: "Le domaine de cette adresse est",
} satisfies Message;

// Each of these two is before the name of the prototype.
export const proposalOpens = {
  en: "This person will be able to open",
  fr: "Cette personne pourra ouvrir",
} satisfies Message;

export const proposalOpensAlready = {
  en: "This person can already open",
  fr: "Cette personne peut déjà ouvrir",
} satisfies Message;

export const proposalOpensNoMore = {
  en: "Confirming gives access to nothing else in the space.",
  fr: "Confirmer ne donne accès à rien d’autre dans l’espace.",
} satisfies Message;

export const proposalCheck = {
  en: "Check the address letter by letter.",
  fr: "Vérifiez l’adresse lettre à lettre.",
} satisfies Message;

export const justNow = {
  en: "just now",
  fr: "à l’instant",
} satisfies Message;

// ago is how long ago, as the language writes it.
export const proposalCheckDetail = (ago: string) =>
  ({
    en: `An application that acts for you proposed it ${ago}. It cannot give access itself.`,
    fr: `Une application qui agit pour vous l’a proposée ${ago}. Elle ne peut pas donner accès elle-même.`,
  }) satisfies Message;

// left is in how long, as the language writes it.
export const proposalEnds = (left: string) =>
  ({
    en: `This request stops ${left}.`,
    fr: `Cette demande s’arrête ${left}.`,
  }) satisfies Message;

export const proposalHasAccessTitle = {
  en: "This person already has access",
  fr: "Cette personne a déjà accès",
} satisfies Message;

export const proposalOwnAddressTitle = {
  en: "This address is yours",
  fr: "Cette adresse est la vôtre",
} satisfies Message;

// Before the name of a prototype of whoever reads it.
export const proposalOwned = {
  en: "You already own",
  fr: "Vous êtes déjà propriétaire de",
} satisfies Message;

export const seePrototype = {
  en: "See the prototype",
  fr: "Voir le prototype",
} satisfies Message;

export const proposalOverTitle = {
  en: "Nothing to confirm here with this account",
  fr: "Rien à confirmer ici avec ce compte",
} satisfies Message;

// The same whichever it is, as the page is not told.
export const proposalOverDetail = {
  en: "Either the request is over or was answered, or it is for another account.",
  fr: "Soit la demande est terminée ou a déjà reçu sa réponse, soit elle s’adresse à un autre compte.",
} satisfies Message;

export const privacyTitle = {
  en: "Privacy",
  fr: "Confidentialité",
} satisfies Message;

export const privacyResponsibleTitle = {
  en: "Who is responsible",
  fr: "Qui est responsable",
} satisfies Message;

export const privacyResponsible = (publisher: string) =>
  ({
    en: `${publisher} answers for what this application keeps about you.`,
    fr: `${publisher} répond de ce que cette application garde sur vous.`,
  }) satisfies Message;

// Before the address to write to.
export const privacyContact = {
  en: "Contact:",
  fr: "Contact\u00a0:",
} satisfies Message;

export const privacyKeptTitle = {
  en: "What is kept, and for how long",
  fr: "Ce qui est gardé, et combien de temps",
} satisfies Message;

export const privacyKept = {
  en: "Neither your name, nor your photo, nor a password. Only:",
  fr: "Ni votre nom, ni votre photo, ni aucun mot de passe. Seulement\u00a0:",
} satisfies Message;

export const privacyEmailKept = {
  en: "Your e-mail address. It comes from the service you sign in with, from the person who shares something with you, or from an application that proposes it to that person. Inside draftbox, only that person sees it. It is kept for as long as anything below is.",
  fr: "Votre adresse e-mail. Elle vient du service avec lequel vous vous connectez, de la personne qui partage quelque chose avec vous, ou d’une application qui le lui propose. Dans draftbox, seule cette personne la voit. Elle est gardée aussi longtemps que l’un des éléments suivants.",
} satisfies Message;

// longest and idle are times, as the language writes them.
export const privacySessionKept = (longest: string, idle: string) =>
  ({
    en: `Your session: when it began, when you last used it and the prototypes you opened. Until you sign out, ${longest} at most, ${idle} if you do not use it.`,
    fr: `Votre session\u00a0: son début, sa dernière utilisation et les prototypes que vous avez ouverts. Jusqu’à votre déconnexion, ${longest} au plus, ${idle} si vous ne l’utilisez pas.`,
  }) satisfies Message;

export const privacySpacesKept = {
  en: "Your spaces, your prototypes and what is shared with you. Until they are deleted, or the access is taken back.",
  fr: "Vos espaces, vos prototypes et ce qui est partagé avec vous. Jusqu’à leur suppression, ou au retrait de l’accès.",
} satisfies Message;

// longest and unanswered are times, as the language writes them. Each step
// of a request, signing in then answering, begins its time again.
export const privacyClientsKept = (longest: string, unanswered: string) =>
  ({
    en: `The applications that ask to use draftbox for you: their address, the name they give themselves, what you allow them and how much they use it. Until you revoke them, ${longest} at most after you allow them. A request you do not allow ends at most ${unanswered} after its last step.`,
    fr: `Les applications qui demandent à utiliser draftbox pour vous\u00a0: leur adresse, le nom qu’elles se donnent, ce que vous leur permettez et combien elles s’en servent. Jusqu’à ce que vous les révoquiez, ${longest} au plus après votre autorisation. Une demande que vous n’autorisez pas prend fin au plus ${unanswered} après sa dernière étape.`,
  }) satisfies Message;

// longest is a time, as the language writes it.
export const privacyProposalsKept = (longest: string) =>
  ({
    en: `What an application proposes to share with you: your address and the prototype. Until the person it asks answers, ${longest} at most.`,
    fr: `Ce qu’une application propose de partager avec vous\u00a0: votre adresse et le prototype. Jusqu’à la réponse de la personne à qui elle le propose, ${longest} au plus.`,
  }) satisfies Message;

export const privacyPublishersKept = {
  en: "The address of an application that publishes a version for you. It stays with that version, for as long as the version is kept.",
  fr: "L’adresse d’une application qui publie une version pour vous. Elle reste avec cette version, aussi longtemps que celle-ci est gardée.",
} satisfies Message;

// Where a prototype may be public, as privacyWhyServicePublic.
export const privacyPublic = {
  en: "Opening a prototype that its owner made public takes no account. draftbox keeps nothing of who opens one, and sets no cookie for it.",
  fr: "Ouvrir un prototype que son propriétaire a rendu public ne demande aucun compte. draftbox ne garde rien de qui l’ouvre, et ne dépose aucun cookie pour cela.",
} satisfies Message;

export const privacyErased = {
  en: "What is over or deleted opens nothing any more. A clean-up, meant to run each day, erases what is left of it.",
  fr: "Ce qui est terminé ou supprimé ne donne plus accès à rien. Un nettoyage, prévu chaque jour, efface ce qu’il en reste.",
} satisfies Message;

export const privacyLogs = {
  en: "The logs of the application hold neither your e-mail address nor your IP address.",
  fr: "Les journaux de l’application ne contiennent ni votre adresse e-mail, ni votre adresse IP.",
} satisfies Message;

export const privacyWhy = { en: "Why", fr: "Pourquoi" } satisfies Message;

export const privacyWhyService = {
  en: "To sign you in, to show a prototype only to the people it is shared with, and to let the applications you allow act for you. This is the service you ask for (GDPR, article 6.1.b).",
  fr: "Pour vous connecter, ne montrer un prototype qu’aux personnes avec qui il est partagé, et laisser agir pour vous les applications que vous autorisez. C’est le service que vous demandez (RGPD, article 6.1.b).",
} satisfies Message;

export const privacyWhyServicePublic = {
  en: "To sign you in, to show a prototype only to the people it is shared with, unless its owner opens it to anyone, and to let the applications you allow act for you. This is the service you ask for (GDPR, article 6.1.b).",
  fr: "Pour vous connecter, ne montrer un prototype qu’aux personnes avec qui il est partagé, sauf si son propriétaire l’ouvre à tout le monde, et laisser agir pour vous les applications que vous autorisez. C’est le service que vous demandez (RGPD, article 6.1.b).",
} satisfies Message;

export const privacyWhyInterest = {
  en: "To protect the service, and to let someone invite you. This is a legitimate interest (GDPR, article 6.1.f).",
  fr: "Pour protéger le service, et permettre à quelqu’un de vous inviter. C’est un intérêt légitime (RGPD, article 6.1.f).",
} satisfies Message;

export const privacyEmailNeeded = {
  en: "Without your e-mail address, you cannot open what is private.",
  fr: "Sans votre adresse e-mail, vous ne pouvez pas ouvrir ce qui est privé.",
} satisfies Message;

export const privacyNever = {
  en: "draftbox does no advertising and no tracking, sells no data and makes no automated decision about you.",
  fr: "draftbox ne fait ni publicité ni pistage, ne vend aucune donnée et ne prend aucune décision automatisée à votre sujet.",
} satisfies Message;

export const privacyCookiesTitle = {
  en: "Cookies",
  fr: "Cookies",
} satisfies Message;

// session, chosen and told are times, as the language writes them.
export const privacyCookies = (session: string, chosen: string, told: string) =>
  ({
    en: `draftbox only sets those that signing in takes, yours or that of an application you allow, for ${session} at most, those that keep the language and the theme you choose, for ${chosen}, and one that tells the next page whose access you just gave or took back, for ${told} at most. None needs your consent.`,
    fr: `draftbox ne dépose que ceux qu’exige la connexion, la vôtre ou celle d’une application que vous autorisez, pour ${session} au plus, ceux qui gardent la langue et le thème que vous choisissez, pour ${chosen}, et un qui dit à la page suivante à qui vous venez de donner ou de retirer un accès, pour ${told} au plus. Aucun ne demande votre consentement.`,
  }) satisfies Message;

export const privacyCookiesOfPrototypes = {
  en: "A prototype is a site of its own: whoever publishes it decides what else it keeps in your browser.",
  fr: "Un prototype est un site à part\u00a0: la personne qui le publie décide de ce qu’il garde d’autre dans votre navigateur.",
} satisfies Message;

// Before what the installation says of itself.
export const privacyHere = {
  en: "On this installation",
  fr: "Sur cette installation",
} satisfies Message;

export const privacyRightsTitle = {
  en: "Your rights",
  fr: "Vos droits",
} satisfies Message;

// Before the address to write to.
export const privacyRights = {
  en: "You may ask to see your data, to correct it, to erase it, to limit its use or to take it elsewhere, and you may object to its use. Write to",
  fr: "Vous pouvez demander l’accès à vos données, leur rectification, leur effacement, la limitation de leur usage ou leur portabilité, et vous opposer à leur usage. Écrivez à",
} satisfies Message;

export const complaint = {
  en: "You may also complain to the data protection authority of your country.",
  fr: "Vous pouvez aussi adresser une réclamation à l’autorité de protection des données de votre pays.",
} satisfies Message;

export const complaintInFrance = {
  en: "In France, complain to the CNIL",
  fr: "En France, adresser une plainte à la CNIL",
} satisfies Message;

// What someone finds who followed an address and did not get there. Told to
// who may not view a prototype whether or not it exists.
export const nothingToOpenTitle = {
  en: "Nothing to open here with this account",
  fr: "Rien à ouvrir ici avec ce compte",
} satisfies Message;

// Before the address of who is signed in.
export const yourAccount = {
  en: "You are using the account",
  fr: "Vous utilisez le compte",
} satisfies Message;

export const nothingToOpenDetail = {
  en: "Either this link leads nowhere, or it is shared with another e-mail address.",
  fr: "Soit ce lien ne mène à rien, soit il est partagé avec une autre adresse e-mail.",
} satisfies Message;

export const askWhichAddress = {
  en: "Ask the person who sent you the link which address they invited.",
  fr: "Demandez à la personne qui vous a envoyé le lien quelle adresse elle a invitée.",
} satisfies Message;

export const changeAccount = {
  en: "Change account",
  fr: "Changer de compte",
} satisfies Message;

export const seeMySpaces = {
  en: "See my spaces",
  fr: "Voir mes espaces",
} satisfies Message;

export const signInToOpenTitle = {
  en: "Sign in to open this link",
  fr: "Connectez-vous pour ouvrir ce lien",
} satisfies Message;

export const signInToOpenDetail = {
  en: "draftbox opens a private prototype only to the people invited to see it.",
  fr: "draftbox n’ouvre un prototype privé qu’aux personnes invitées à le voir.",
} satisfies Message;

export const notPublishedTitle = {
  en: "Nothing is published yet",
  fr: "Rien n’est encore publié",
} satisfies Message;

export const notPublishedDetail = (label: string) =>
  ({
    en: `You have access to ${label}, which has no version yet. Try again once one is published.`,
    fr: `Vous avez accès à ${label}, qui n’a pas encore de version. Réessayez quand une version sera publiée.`,
  }) satisfies Message;

// To who opens a prototype because it is public: its name is not theirs to
// know.
export const notPublishedPublicDetail = {
  en: "This prototype has no version yet. Try again once one is published.",
  fr: "Ce prototype n’a pas encore de version. Réessayez quand une version sera publiée.",
} satisfies Message;

export const noSuchPageTitle = {
  en: "No page to show here",
  fr: "Aucune page à montrer ici",
} satisfies Message;

// True too of who was let in, or of what was published, a moment ago.
export const noSuchPageDetail = (label: string) =>
  ({
    en: `You have access to ${label}, but the page you asked for may not be in its latest version. Open it from its first page.`,
    fr: `Vous avez accès à ${label}, mais la page demandée n’est peut-être pas dans sa dernière version. Ouvrez-le par sa première page.`,
  }) satisfies Message;

export const noSuchPagePublicDetail = {
  en: "The page you asked for may not be in the latest version of this prototype. Open it from its first page.",
  fr: "La page demandée n’est peut-être pas dans la dernière version de ce prototype. Ouvrez-le par sa première page.",
} satisfies Message;

export const unfinishedTitle = {
  en: "Sign-in did not finish",
  fr: "La connexion n’a pas abouti",
} satisfies Message;

export const unfinishedDetail = {
  en: "It may have been cancelled or taken too long. Try again. If it happens again, check that your browser accepts cookies and that the service you sign in with has verified your e-mail address.",
  fr: "Elle a peut-être été annulée, ou a pris trop de temps. Réessayez. Si cela se reproduit, vérifiez que votre navigateur accepte les cookies et que le service avec lequel vous vous connectez a vérifié votre adresse e-mail.",
} satisfies Message;

export const tryAgain = { en: "Try again", fr: "Réessayer" } satisfies Message;
