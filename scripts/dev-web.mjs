// Runs the backend hub and both frontends locally:
//   backend/hub        → hub (REST + WebSocket + data gateway)  :4100
//   geovox-hub-server  → operator console                        :3000
//   geovox-responder   → responder (field) app                   :3001
// The Python AI services are started separately (backend/scripts/start_services.sh or docker compose).
// Usage: node scripts/dev-web.mjs
import { spawn } from "node:child_process";

const apps = [
  ["backend/hub", "\x1b[35m"],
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
