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

export const agentRequestTitle = {
  en: "Let an application use draftbox for you?",
  fr: "Autoriser une application à utiliser draftbox pour vous ?",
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

export const agentDescribedAt = {
  en: "It is described at",
  fr: "Elle est décrite sur",
} satisfies Message;

export const agentAnswerGoesTo = {
  en: "Your answer goes to",
  fr: "Votre réponse est envoyée à",
} satisfies Message;

export const agentAccount = {
  en: "It would act as",
  fr: "Elle agirait en tant que",
} satisfies Message;

export const agentOnThisComputer = {
  en: "Your answer goes to an application on this computer.",
  fr: "Votre réponse est envoyée à une application sur cet ordinateur.",
} satisfies Message;

export const agentOnThisComputerDetail = {
  en: "Any program running on it could have asked under this name. Allow only if you have just started this yourself.",
  fr: "N’importe quel programme qui y tourne a pu faire cette demande sous ce nom. N’autorisez que si vous venez de la lancer vous-même.",
} satisfies Message;

export const agentAsksTo = {
  en: "It asks to",
  fr: "Elle demande à",
} satisfies Message;

export const agentReads = {
  en: "See your spaces, your prototypes and their versions, but not who they are shared with.",
  fr: "Voir vos espaces, vos prototypes et leurs versions, mais pas avec qui ils sont partagés.",
} satisfies Message;

export const agentPublishes = {
  en: "Create prototypes and publish versions in your spaces.",
  fr: "Créer des prototypes et publier des versions dans vos espaces.",
} satisfies Message;

export const agentCreatesSpaces = {
  en: "Create spaces that you own, shared with nobody until you share them.",
  fr: "Créer des espaces qui vous appartiennent, partagés avec personne tant que vous ne les partagez pas.",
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
  en: "You allowed these applications to use draftbox for you. They can go on after you sign out, until their access ends or you revoke it.",
  fr: "Vous avez autorisé ces applications à utiliser draftbox pour vous. Elles le peuvent encore après votre déconnexion, jusqu’à la fin de leur accès ou jusqu’à ce que vous le révoquiez.",
} satisfies Message;

export const agentsNamesUnchecked = {
  en: "They choose their names, and nothing vouches for them: go by the address under each.",
  fr: "Elles choisissent leur nom, et rien ne le garantit : fiez-vous à l’adresse qui le suit.",
} satisfies Message;

export const noAgents = {
  en: "No application can use draftbox for you. One that you allow shows here.",
  fr: "Aucune application ne peut utiliser draftbox pour vous. Celles que vous autorisez s’affichent ici.",
} satisfies Message;

// Each before a day.
export const agentLastAllowed = {
  en: "Last allowed on",
  fr: "Dernière autorisation le",
} satisfies Message;

export const agentUntil = {
  en: "Access ends on",
  fr: "Fin de l’accès le",
} satisfies Message;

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

// days is how long what a consent gives lasts at most.
export const agentKeepsFor = (days: number) =>
  ({
    en: `If you allow it, it can do so for ${days} days at most.`,
    fr: `Si vous l’autorisez, elle le pourra pendant ${days} jours au plus.`,
  }) satisfies Message;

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
