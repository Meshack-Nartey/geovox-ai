/**
 * GeoVox backend hub — one process, one port (default 4100):
 *   • REST under /hub/api   (auth, personnel, missions data, events, voice upload)
 *   • WebSocket /hub/ws     (live node network: positions, tasks, chat, missions)
 *   • data gateway /api     (OSM search/boundaries, live layers: ADS-B, AIS, satellites, cables, fires)
 *
 * The operator console (geovox-operator) and the responder app (geovox-responder) are separate
 * frontends that talk to this server from their own origins — allow them with GEOVOX_ALLOWED_ORIGINS.
 *
 * HTTPS is enabled automatically when certificates/geovox-{key,cert}.pem exist
 * (`npm run certs`). Phones need HTTPS for microphone + GPS on the LAN.
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { HUB_WS_PATH } from "@geovox/shared/hub-protocol";
import { handleGateway } from "./api/gateway";
import { DATA_DIR } from "./data-dir";
import { closeDb, initDb } from "./db";
import { aiStatus } from "@/server/ai";

const port = Number(process.env.PORT || 4100);
const certDir = path.resolve(__dirname, "../certificates");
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
  aiStatus(true); // logs whether Whisper / the language model (GeoVox AI gateway) are reachable

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  server.on("request", (req, res) => {
    const url = req.url ?? "/";
    if (url.startsWith("/hub/api/")) return void handleRest(req, res);
    if (url.startsWith("/api/")) {
      // Read-only data endpoints for the map layers: allow-listed frontends get CORS.
      const origin = req.headers.origin;
      if (origin && !originAllowed(origin, req.headers.host)) {
        res.writeHead(403, { "Content-Type": "application/json" });
        return void res.end(JSON.stringify({ error: "Origin not allowed" }));
      }
      if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        return void res.end();
      }
      return void handleGateway(req, res).catch((e) => {
        console.warn("[gateway]", (e as Error).message);
        if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "gateway error" }));
      });
    }
    if (url === "/" || url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ service: "geovox-hub", health: "/hub/api/health", ws: HUB_WS_PATH }));
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });

  server.on("upgrade", (req, socket, head) => {
    if (!req.url?.startsWith(HUB_WS_PATH)) return void socket.destroy();
    // Only the operator console and allow-listed responder origins may join the network
    if (!originAllowed(req.headers.origin, req.headers.host)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      return void socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => attach(ws, req));
  });

  server.listen(port, "0.0.0.0", () => {
    const proto = tls ? "https" : "http";
    const lan = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => `${proto}://${i!.address}:${port}`);
    console.log(`\n  GeoVox backend hub`);
    console.log(`  ▸ Local:   ${proto}://localhost:${port}`);
    for (const u of lan) console.log(`  ▸ Network: ${u}`);
    if (!tls) console.log("  ⚠ HTTP only: phones on the LAN need HTTPS for mic + GPS. Run `npm run certs` in backend/hub and restart.");
    console.log(`  ▸ Hub:     ${proto.replace("http", "ws")}://localhost:${port}${HUB_WS_PATH}`);
    console.log(`  ▸ Data:    ${DATA_DIR}\n`);
  });
}

// Flush pending MongoDB writes when the host stops the container (Railway, Docker: SIGTERM).
// Bounded, so an unreachable database cannot keep the process alive until the host force-kills it.
const SHUTDOWN_TIMEOUT_MS = 8000;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    const timeout = new Promise<void>((resolve) =>
      setTimeout(() => {
        console.error(`[db] shutdown: pending writes not flushed after ${SHUTDOWN_TIMEOUT_MS / 1000} s, exiting anyway`);
        resolve();
      }, SHUTDOWN_TIMEOUT_MS).unref(),
    );
    Promise.race([closeDb(), timeout])
      .catch((e) => console.error("[db] close failed:", (e as Error).message))
      .finally(() => process.exit(0));
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
