/**
 * Generates a self-signed TLS certificate for the GeoVox server so phones on the LAN can use
 * the microphone and GPS (both require a secure context). Covers localhost + every LAN IPv4.
 * Usage: npm run certs   (then restart `npm run dev`; accept the certificate warning once per device)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";

const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "certificates");
mkdirSync(dir, { recursive: true });
const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === "IPv4").map((i) => i.address);
const san = ["DNS:localhost", ...new Set(ips)].map((v, i) => (i === 0 ? v : `IP:${v}`)).join(",");
const cnf = path.join(dir, "openssl.cnf");
writeFileSync(
  cnf,
  `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=GeoVox local\n[ext]\nsubjectAltName=${san}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`,
);
execFileSync("openssl", [
  "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30",
  "-keyout", path.join(dir, "geovox-key.pem"), "-out", path.join(dir, "geovox-cert.pem"), "-config", cnf,
], { stdio: "inherit" });
console.log(`certificate written to ${dir}\nSAN: ${san}`);
