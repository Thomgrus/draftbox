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

// For a page of the application. It loads its styles and its images from
// this host alone, sends its forms nowhere else, and nothing may frame it.
// A link that leaves it does not tell where it was followed from, and one
// that stays does: under a policy that never tells, a browser names no
// origin when it sends a form, and the form would be refused as one sent
// from elsewhere. It loads no script at all and reaches nothing from one,
// unless it is the page that publishes: that one runs the scripts of this
// host, which may ask this host and send to uploads, a source as a
// content security policy spells one.
export function pageHeaders(uploads?: string) {
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'"],
      formAction: ["'self'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
      ...(uploads !== undefined && {
        scriptSrc: ["'self'"],
        connectSrc: ["'self'", uploads],
      }),
    },
    referrerPolicy: "same-origin",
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
