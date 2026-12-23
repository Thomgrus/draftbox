import { secureHeaders } from "hono/secure-headers";

// Two years, the least a browser list of hosts to reach encrypted asks for.
const ENCRYPTED = "max-age=63072000; includeSubDomains";

// For what the application answers itself. None of it is a page: nothing
// may frame an answer, and an answer loads nothing.
export function applicationHeaders() {
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: ENCRYPTED,
    xFrameOptions: "DENY",
  });
}

// For a prototype, a site that someone else wrote. Only its own pages may
// frame it, a link that leaves it does not tell where it was followed from,
// and it may not ask its viewer for a device, a place, a credential or a
// payment.
export function prototypeHeaders() {
  return secureHeaders({
    contentSecurityPolicy: { frameAncestors: ["'self'"] },
    referrerPolicy: "same-origin",
    strictTransportSecurity: ENCRYPTED,
    permissionsPolicy: {
      bluetooth: [],
      camera: [],
      displayCapture: [],
      geolocation: [],
      hid: [],
      identityCredentialsGet: [],
      microphone: [],
      midi: [],
      otpCredentials: [],
      payment: [],
      publickeyCredentialsGet: [],
      serial: [],
      usb: [],
    },
  });
}
