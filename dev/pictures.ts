// Takes the pictures that the prototypes of a stack of this machine are
// missing, as an installation does on a schedule.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { startCamera } from "./services/camera.ts";
import { FIRST_PORT, keptAt, portsFrom } from "./settings.ts";

// Of the stack whose first port this is, while it runs. Tells what
// came of it, and fails when something kept it from taking them.
export async function takePictures(first: number): Promise<void> {
  const camera = await startCamera();
  try {
    const capture = spawn(process.execPath, ["dist/composition/capture.js"], {
      env: { ...keptAt(portsFrom(first)), DRAFTBOX_CAMERA: camera.origin },
      stdio: "inherit",
    });
    const [code] = await once(capture, "exit");
    if (code !== 0) throw new Error("the pictures were not all taken");
  } finally {
    await camera.stop();
  }
}

if (import.meta.main) await takePictures(FIRST_PORT);
