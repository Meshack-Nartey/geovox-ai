import type { StyleSpecification } from "maplibre-gl";

export type BaseStyle = "streets" | "light" | "dark" | "satellite";

const satellite: StyleSpecification = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    imagery: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
  },
  layers: [{ id: "imagery", type: "raster", source: "imagery" }],
};

/** Same base maps as the Operator console. */
export const BASE_STYLES: Record<BaseStyle, { label: string; hint: string; style: string | StyleSpecification; swatch: string }> = {
  streets: { label: "Streets", hint: "Full colour", style: "https://tiles.openfreemap.org/styles/liberty", swatch: "#f2efe9" },
  light: { label: "Light", hint: "Daylight, high contrast", style: "https://tiles.openfreemap.org/styles/positron", swatch: "#fafafa" },
  dark: { label: "Dark", hint: "Night use", style: "https://tiles.openfreemap.org/styles/dark", swatch: "#2b2b2b" },
  satellite: { label: "Satellite", hint: "Aerial imagery", style: satellite, swatch: "#3d4a33" },
};
