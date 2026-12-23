import { secureHeaders } from "hono/secure-headers";

// For two years, a browser reaches the host encrypted only. Not the hosts
// under it: who deploys the application may have others there, and no
// cookie here can be set from one of them.
const ENCRYPTED_ONLY = "max-age=63072000";

// For what the application answers itself. None of it is a page: nothing
// may frame an answer, and an answer loads nothing.
export function applicationHeaders() {
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: ENCRYPTED_ONLY,
    xFrameOptions: "DENY",
  });
}

// For a prototype, a site that someone else wrote. Only its own pages may
// frame it, and a link that leaves it does not tell where it was followed
// from unless the page says otherwise. It is denied what a page asks its
// viewer for, a device, a place, a credential or a payment, as far as Hono
// knows the names: browsers keep adding such features.
export function prototypeHeaders() {
  return secureHeaders({
    contentSecurityPolicy: { frameAncestors: ["'self'"] },
    referrerPolicy: "same-origin",
    strictTransportSecurity: ENCRYPTED_ONLY,
    permissionsPolicy: {
      accelerometer: [],
      allScreensCapture: [],
      bluetooth: [],
      camera: [],
      capturedSurfaceControl: [],
      clipboardRead: [],
      digitalCredentialsGet: [],
      directSockets: [],
      displayCapture: [],
      geolocation: [],
      gyroscope: [],
      hid: [],
      identityCredentialsGet: [],
      idleDetection: [],
      localFonts: [],
      magnetometer: [],
      microphone: [],
      midi: [],
      otpCredentials: [],
      payment: [],
      publickeyCredentialsGet: [],
      serial: [],
      smartCard: [],
      storageAccess: [],
      usb: [],
      windowManagement: [],
      xrSpatialTracking: [],
    },
  });
}
