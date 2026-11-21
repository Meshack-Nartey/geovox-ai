/**
 * Where the GeoVox backend (hub REST + WebSocket + data gateway) lives.
 * Set NEXT_PUBLIC_HUB_URL in production; in development it is the same host on port 4100.
 */
import { normaliseHubUrl } from "@geovox/shared/hub-client";

export function hubUrl(): string {
  if (process.env.NEXT_PUBLIC_HUB_URL) return normaliseHubUrl(process.env.NEXT_PUBLIC_HUB_URL);
  if (typeof window === "undefined") return "";
  return `${location.protocol}//${location.hostname}:4100`;
}

/** URL of a data-gateway endpoint on the backend, e.g. apiUrl("/api/osm/search?q=Paris"). */
export const apiUrl = (path: string) => `${hubUrl()}${path}`;
