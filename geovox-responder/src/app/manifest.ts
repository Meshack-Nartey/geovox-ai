import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GeoVox Field",
    short_name: "GeoVox",
    description: "Voice reporting and routed tasks for field responders",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b3d91",
    theme_color: "#0b3d91",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
