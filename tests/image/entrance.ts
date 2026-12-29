// What an installation puts in front of deploy/compose.yaml, for
// compose.image.test.ts: it speaks HTTPS and passes each request on by the
// host it names. The identity provider answers next to it, where anyone is
// who they say they are. It runs in a container, from the image of the
// application.
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { startProvider } from "../../dev/services/provider.ts";

const {
  DRAFTBOX_ORIGIN = "",
  DRAFTBOX_STORAGE_ENDPOINT = "",
  DRAFTBOX_OIDC_ISSUER = "",
  DRAFTBOX_OIDC_CLIENT_ID = "",
  DRAFTBOX_OIDC_CLIENT_SECRET = "",
} = process.env;
const files = new URL(DRAFTBOX_STORAGE_ENDPOINT);
const identity = new URL(DRAFTBOX_OIDC_ISSUER);
const tls = {
  cert: readFileSync("/run/entrance/cert.pem", "utf8"),
  key: readFileSync("/run/entrance/key.pem", "utf8"),
};

createServer(tls, (incoming, outgoing) => {
  const { method, url: path, headers } = incoming;
  const to =
    headers.host === files.host
      ? { host: "storage", port: 7070 }
      : { host: "application", port: 8080 };
  const passed = request({ ...to, method, path, headers }, (answer) => {
    outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(outgoing);
  });
  passed.once("error", () => outgoing.destroy());
  incoming.pipe(passed);
}).listen(Number(files.port));

await startProvider({
  port: Number(identity.port),
  name: identity.hostname,
  tls,
  client: { id: DRAFTBOX_OIDC_CLIENT_ID, secret: DRAFTBOX_OIDC_CLIENT_SECRET },
  redirectUri: `${DRAFTBOX_ORIGIN}/sign-in/callback`,
  account: (id) => ({ email: id, verified: true }),
});
