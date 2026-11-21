"use client";

import dynamic from "next/dynamic";
import { LogoMark } from "./Logo";

const Dashboard = dynamic(() => import("./Dashboard"), {
  ssr: false,
  loading: () => (
    <div className="grid h-dvh w-screen place-items-center bg-[#f1f3f4]">
      <div className="flex flex-col items-center gap-3 text-[#5f6368]">
        <LogoMark size={44} />
        <span className="text-[14px]">Loading operational picture…</span>
      </div>
    </div>
  ),
});

export function ClientApp() {
  return <Dashboard />;
}
