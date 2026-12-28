import { spawn } from "node:child_process";
import { once } from "node:events";

// What docker says and the status it ends with. The values of env reach
// it by name alone, never on its command line.
export async function docker(
  args: readonly string[],
  env: Record<string, string> = {},
) {
  const child = spawn("docker", args, {
    env: { ...process.env, ...env },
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
