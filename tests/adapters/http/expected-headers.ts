// What every answer says to a browser besides its content, whatever the
// answer: reach this host encrypted only, for two years, guess no content type,
// let no other origin load the answer or keep a hold on its window.
const ALWAYS = {
  "strict-transport-security": "max-age=63072000",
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

// A page loads its styles and images from its own host, sends its forms
// there, sits in no frame and tells its own host alone where a link was
// followed from.
export const PAGE_HEADERS = {
  ...ALWAYS,
  "content-security-policy":
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
};

// The page that publishes also runs the scripts of its own host, which ask
// that host and send to where uploads go, and nowhere else.
export const publishingPageHeaders = (uploads: string) => ({
  ...PAGE_HEADERS,
  "content-security-policy": `${PAGE_HEADERS["content-security-policy"]}; script-src 'self'; connect-src 'self' ${uploads}`,
});

const DENIED = [
  "accelerometer",
  "all-screens-capture",
  "bluetooth",
  "camera",
  "captured-surface-control",
  "clipboard-read",
  "digital-credentials-get",
  "direct-sockets",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "identity-credentials-get",
  "idle-detection",
  "local-fonts",
  "magnetometer",
  "microphone",
  "midi",
  "otp-credentials",
  "payment",
  "publickey-credentials-get",
  "serial",
  "smart-card",
  "storage-access",
  "usb",
  "window-management",
  "xr-spatial-tracking",
];

// A prototype sits in its own frames only, tells its own pages alone where
// a link was followed from, and is denied each of the features above.
export const PROTOTYPE_HEADERS = {
  ...ALWAYS,
  "content-security-policy": "frame-ancestors 'self'",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "same-origin",
  "permissions-policy": DENIED.map((feature) => `${feature}=()`).join(", "),
  "cache-control": "private, no-cache",
  // Of every prototype, so that it does not tell which are public.
  "x-robots-tag": "noindex, nofollow",
};
