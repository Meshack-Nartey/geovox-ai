/**
 * GeoVox server — one process, one port:
 *   • the Next.js dashboard (pages + /api data-gateway routes)
 *   • the GeoVox Hub: REST under /hub/api and the node network on WebSocket /hub/ws
 *
 * HTTPS is enabled automatically when certificates/geovox-{key,cert}.pem exist
 * (`npm run certs`). Phones need HTTPS for microphone + GPS on the LAN.
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import { networkInterfaces } from "node:os";
import path from "node:path";
import next from "next";
import { WebSocketServer } from "ws";
import { HUB_WS_PATH } from "../src/lib/hub-protocol";
import { aiStatus } from "../src/server/ai";
import { closeDb, initDb } from "./db";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const certDir = path.join(process.cwd(), "certificates");
const keyFile = path.join(certDir, "geovox-key.pem");
const certFile = path.join(certDir, "geovox-cert.pem");
const tls = process.env.HTTPS !== "0" && existsSync(keyFile) && existsSync(certFile);

const server = tls ? createHttps({ key: readFileSync(keyFile), cert: readFileSync(certFile) }) : createHttp();

async function main() {
  // The database must be ready before the Hub modules load: missions.ts reads it at import time.
  await initDb();
  const { attach } = await import("./hub");
  const { ensureAdmin, handleRest, originAllowed } = await import("./rest");
  ensureAdmin();
  aiStatus(true); // logs whether Whisper / Mistral (GeoVox AI gateway) are reachable
  const app = next({ dev, httpServer: server, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  const upgrade = app.getUpgradeHandler(); // only available after prepare()

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  server.on("request", (req, res) => {
    if (req.url?.startsWith("/hub/api/")) return void handleRest(req, res);
    // Data-gateway routes (/api/osm, /api/layers, /api/air, …) are also used by the Responder app,
    // which runs on its own origin: allow-listed origins get CORS for these read-only GETs.
    if (req.url?.startsWith("/api/")) {
      const origin = req.headers.origin;
      if (origin && originAllowed(origin, req.headers.host)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") {
          res.writeHead(204);
          return void res.end();
        }
      }
    }
    return void handle(req, res);
  });
  server.on("upgrade", (req, socket, head) => {
    if (req.url?.startsWith(HUB_WS_PATH)) {
      // Only the operator console (same origin) and allow-listed Field app origins may join the network
      if (!originAllowed(req.headers.origin, req.headers.host)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        return socket.destroy();
      }
      wss.handleUpgrade(req, socket, head, (ws) => attach(ws, req));
    }
    else upgrade(req, socket, head);
  });

  server.listen(port, "0.0.0.0", () => {
    const proto = tls ? "https" : "http";
    const lan = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => `${proto}://${i!.address}:${port}`);
    console.log(`\n  GeoVox Operator console + Hub ${dev ? "(dev)" : ""}`);
    console.log(`  ▸ Local:   ${proto}://localhost:${port}`);
    for (const u of lan) console.log(`  ▸ Network: ${u}`);
    if (!tls) console.log("  ⚠ HTTP only: phones on the LAN need HTTPS for mic + GPS. Run `npm run certs` and restart.");
    console.log(`  ▸ Hub:     ${proto.replace("http", "ws")}://localhost:${port}${HUB_WS_PATH}\n`);
  });
}

// Flush pending MongoDB writes when the host stops the container (Railway, Docker: SIGTERM).
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    closeDb()
      .catch((e) => console.error("[db] close failed:", (e as Error).message))
      .finally(() => process.exit(0));
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
