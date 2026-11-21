"use client";

import dynamic from "next/dynamic";

const FieldRoot = dynamic(() => import("./FieldApp"), {
  ssr: false,
  loading: () => <div className="grid h-dvh place-items-center bg-[#0b3d91] text-[15px] text-white/80">GeoVox Field…</div>,
});

export function FieldClient() {
  return <FieldRoot />;
}
