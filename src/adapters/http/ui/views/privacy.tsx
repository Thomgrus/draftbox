import { LIMITS } from "../../../../domain/limits.ts";
import { JUST_DONE_KEPT_FOR } from "../just-done.ts";
import {
  complaint,
  complaintInFrance,
  type Message,
  privacyClientsKept,
  privacyContact,
  privacyCookies,
  privacyCookiesOfPrototypes,
  privacyCookiesTitle,
  privacyEmailKept,
  privacyEmailNeeded,
  privacyErased,
  privacyHere,
  privacyKept,
  privacyKeptTitle,
  privacyLogs,
  privacyNever,
  privacyProposalsKept,
  privacyPublic,
  privacyPublishersKept,
  privacyResponsible,
  privacyResponsibleTitle,
  privacyRights,
  privacyRightsTitle,
  privacySessionKept,
  privacySpacesKept,
  privacyTitle,
  privacyWhy,
  privacyWhyInterest,
  privacyWhyService,
  privacyWhyServicePublic,
} from "../messages.ts";
import { type Language, PREFERENCES_KEPT_FOR } from "../preferences.ts";
import type { PrivacySettings } from "../privacy-settings.ts";
import { type Frame, Layout } from "./layout.tsx";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const UNITS = { minute: MINUTE, hour: HOUR, day: DAY, year: 365 * DAY };

// A time in milliseconds, told in a unit as language writes it. In a
// sentence, its number and its unit stay on one line.
function lasting(time: number, unit: keyof typeof UNITS, language: Language) {
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit,
    unitDisplay: "long",
  })
    .format(time / UNITS[unit])
    .replace(" ", "\u00a0");
}

// Where someone in France complains of what is done with their data.
const CNIL = "https://www.cnil.fr/fr/adresser-une-plainte";

// What the application keeps of people, for how long and why, which is so
// wherever it is installed, with what the installation says of itself.
export function PrivacyPage(props: {
  readonly frame: Frame;
  readonly settings: PrivacySettings;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { frame, settings, publicLinks } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const session = lasting(LIMITS.sessionAge, "day", language);
  const idle = lasting(LIMITS.sessionIdleTime, "hour", language);
  const grant = lasting(LIMITS.agentGrantAge, "day", language);
  const unanswered = lasting(LIMITS.authorizationTime, "minute", language);
  const proposal = lasting(LIMITS.accessProposalTime, "minute", language);
  const chosen = lasting(PREFERENCES_KEPT_FOR * 1000, "year", language);
  const told = lasting(JUST_DONE_KEPT_FOR * 1000, "minute", language);
  const address = <a href={`mailto:${settings.contact}`}>{settings.contact}</a>;
  return (
    <Layout frame={frame} title={privacyTitle}>
      <article>
        <h1>{say(privacyTitle)}</h1>
        <h2>{say(privacyResponsibleTitle)}</h2>
        <p>{say(privacyResponsible(settings.publisher))}</p>
        <p>
          {say(privacyContact)} {address}
        </p>
        <h2>{say(privacyKeptTitle)}</h2>
        <p>{say(privacyKept)}</p>
        <ul>
          <li>{say(privacyEmailKept)}</li>
          <li>{say(privacySessionKept(session, idle))}</li>
          <li>{say(privacySpacesKept)}</li>
          <li>{say(privacyClientsKept(grant, unanswered))}</li>
          <li>{say(privacyPublishersKept)}</li>
          <li>{say(privacyProposalsKept(proposal))}</li>
        </ul>
        {publicLinks ? <p>{say(privacyPublic)}</p> : null}
        <p>{say(privacyErased)}</p>
        <p>{say(privacyLogs)}</p>
        <h2>{say(privacyWhy)}</h2>
        <ul>
          <li>
            {say(publicLinks ? privacyWhyServicePublic : privacyWhyService)}
          </li>
          <li>{say(privacyWhyInterest)}</li>
        </ul>
        <p>{say(privacyEmailNeeded)}</p>
        <p>{say(privacyNever)}</p>
        <h2>{say(privacyCookiesTitle)}</h2>
        <p>{say(privacyCookies(session, chosen, told))}</p>
        <p>{say(privacyCookiesOfPrototypes)}</p>
        <h2>{say(privacyHere)}</h2>
        {settings.told[language].map((paragraph) => (
          <p>{paragraph}</p>
        ))}
        <h2>{say(privacyRightsTitle)}</h2>
        <p>
          {say(privacyRights)} {address}
        </p>
        <p>
          {say(complaint)}{" "}
          <a href={CNIL} hreflang="fr">
            {say(complaintInFrance)}
          </a>
        </p>
      </article>
    </Layout>
  );
}
