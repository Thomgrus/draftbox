// What every answer says to a browser besides its content, whatever the
// answer: reach this host encrypted for two years, guess no content type,
// let no other origin load the answer or keep a hold on its window.
const ALWAYS = {
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "origin-agent-cluster": "?1",
  "x-dns-prefetch-control": "off",
  "x-download-options": "noopen",
  "x-permitted-cross-domain-policies": "none",
  "x-xss-protection": "0",
};

// The application's own answers load nothing, sit in no frame and tell no
// one where a link was followed from.
export const APPLICATION_HEADERS = {
  ...ALWAYS,
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

const DENIED = [
  "bluetooth",
  "camera",
  "display-capture",
  "geolocation",
  "hid",
  "identity-credentials-get",
  "microphone",
  "midi",
  "otp-credentials",
  "payment",
  "publickey-credentials-get",
  "serial",
  "usb",
];

// A prototype sits in its own frames only, tells its own pages alone where
// a link was followed from, and asks its viewer for nothing of theirs.
export const PROTOTYPE_HEADERS = {
  ...ALWAYS,
  "content-security-policy": "frame-ancestors 'self'",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "same-origin",
  "permissions-policy": DENIED.map((feature) => `${feature}=()`).join(", "),
  "cache-control": "private, no-cache",
};
