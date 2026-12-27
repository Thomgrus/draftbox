// The one client that the application of this machine knows without
// reading its document from the network: no machine answers at its
// address, a name kept for examples. It is an application on this
// computer, the kind that warrants the most care on the page that asks.
const ID = "https://agent.example/oauth/client.json";
const NAME = "Example Agent";

export const AGENT = {
  id: ID,
  document: {
    client_id: ID,
    client_name: NAME,
    application_type: "native",
    redirect_uris: ["http://127.0.0.1/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  },
};

// The same answered at one address alone, which its own address names: a
// site or, at an address that no host is asked at, an application that the
// computer opens. Its address names what it calls itself too.
export const clientAnsweredAt = (redirect: string, name = NAME) =>
  `${ID}?${new URLSearchParams({ redirect, name })}`;

// The document at an address, if it is one of those above.
export function documentAt(address: string) {
  if (address === ID) return AGENT.document;
  const asked = URL.parse(address)?.searchParams;
  const redirect = asked?.get("redirect") ?? "";
  const name = asked?.get("name") ?? "";
  return address === clientAnsweredAt(redirect, name)
    ? {
        ...AGENT.document,
        client_id: address,
        client_name: name,
        application_type: /^https?:/.test(redirect) ? "web" : "native",
        redirect_uris: [redirect],
      }
    : undefined;
}
