import type { StyleSpecification } from "maplibre-gl";
import type { BaseStyle } from "./store";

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

export const BASE_STYLES: Record<BaseStyle, { label: string; style: string | StyleSpecification; swatch: string }> = {
  streets: { label: "Streets", style: "https://tiles.openfreemap.org/styles/liberty", swatch: "#f2efe9" },
  light: { label: "Light", style: "https://tiles.openfreemap.org/styles/positron", swatch: "#fafafa" },
  dark: { label: "Dark", style: "https://tiles.openfreemap.org/styles/dark", swatch: "#2b2b2b" },
  satellite: { label: "Satellite", style: satellite, swatch: "#3d4a33" },
};
