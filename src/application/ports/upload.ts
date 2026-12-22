import type { VersionFile } from "../../domain/version.ts";

// Where a browser sends the bytes of one content, and with which headers.
export type UploadTarget = {
  readonly url: string;
  readonly method: "PUT";
  readonly headers: Readonly<Record<string, string>>;
};

// A content that still has to be uploaded, and where to.
export type Upload = {
  readonly content: VersionFile;
  readonly target: UploadTarget;
};
