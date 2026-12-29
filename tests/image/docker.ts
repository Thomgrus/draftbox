import { spawn } from "node:child_process";
import { once } from "node:events";

// The environment of this process but the settings of draftbox, which mise
// loads from a .env at the root: Compose would take them over those of the
// file that a test gives it.
const surroundings = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("DRAFTBOX_")),
);

// What docker says and the status it ends with. The values of env reach
// it by name alone, never on its command line.
export async function docker(
  args: readonly string[],
  env: Record<string, string> = {},
) {
  const child = spawn("docker", args, {
    env: { ...surroundings, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const [code] = await once(child, "close");
  return { code, said };
}
