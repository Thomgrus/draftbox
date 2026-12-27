// The one client that the application of this machine knows without
// reading its document from the network: no machine answers at its
// address, a name kept for examples. It is an application on this
// computer, the kind that warrants the most care on the page that asks.
const ID = "https://agent.example/oauth/client.json";

export const AGENT = {
  id: ID,
  document: {
    client_id: ID,
    client_name: "Example Agent",
    application_type: "native",
    redirect_uris: ["http://127.0.0.1/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  },
};

// The same answered at one address alone, which its own address names: a
// site or, at an address that no host is asked at, an application that the
// computer opens.
export const clientAnsweredAt = (redirect: string) =>
  `${ID}?${new URLSearchParams({ redirect })}`;

// The document at an address, if it is one of those above.
export function documentAt(address: string) {
  if (address === ID) return AGENT.document;
  const redirect = URL.parse(address)?.searchParams.get("redirect") ?? "";
  return address === clientAnsweredAt(redirect)
    ? {
        ...AGENT.document,
        client_id: address,
        application_type: /^https?:/.test(redirect) ? "web" : "native",
        redirect_uris: [redirect],
      }
    : undefined;
}
