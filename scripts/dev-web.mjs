// Runs both web deployments locally:
//   geovox-hub-server  → Operator console + GeoVox Hub on :3000
//   geovox-responder   → Responder (field) app on :3001
// Usage: node scripts/dev-web.mjs
import { spawn } from "node:child_process";

const apps = [
  ["geovox-hub-server", "\x1b[34m"],
  ["geovox-responder", "\x1b[33m"],
];
const procs = apps.map(([dir, color]) => {
  const p = spawn("npm", ["--prefix", dir, "run", "dev"], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
  const tag = `${color}[${dir}]\x1b[0m `;
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, tag)));
  p.on("exit", (code) => console.log(`${tag}exited (${code})`));
  return p;
});
const stop = () => procs.forEach((p) => p.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
