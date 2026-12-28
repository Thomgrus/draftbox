// What nobody can guess, as draftbox draws it: 32 random bytes, in
// base64url.
export const SECRET_FORMAT = /^[A-Za-z0-9_-]{43}$/;

// What the storage knows a secret by: its SHA-256, in lowercase
// hexadecimal. Who reads the storage learns no secret.
export const DIGEST_FORMAT = /^[0-9a-f]{64}$/;
