/** GeoVox mark: a map pin carrying a voice waveform. `tone="dark"` is for dark backgrounds. */
export function LogoMark({ size = 28, tone = "light", accent = "#4c8dff" }: { size?: number; tone?: "light" | "dark"; accent?: string }) {
  const id = `gvl-${tone}-${accent.replace("#", "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id={id} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={accent} />
          <stop offset="1" stopColor={tone === "dark" ? "#2b46c9" : "#0b3d91"} />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <rect x=".5" y=".5" width="31" height="31" rx="8.5" fill="none" stroke="#fff" strokeOpacity={tone === "dark" ? 0.22 : 0} />
      <path d="M16 6.2c-4.5 0-8.1 3.5-8.1 7.8 0 5.8 8.1 11.6 8.1 11.6s8.1-5.8 8.1-11.6c0-4.3-3.6-7.8-8.1-7.8z" fill="#fff" />
      <rect x="12.1" y="11.7" width="1.7" height="4.9" rx=".85" fill={accent} />
      <rect x="15.15" y="9.6" width="1.7" height="9" rx=".85" fill={accent} />
      <rect x="18.2" y="11.7" width="1.7" height="4.9" rx=".85" fill={accent} />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className="text-[19px] font-semibold tracking-tight text-[#202124]">
        Geo<span className="text-[#0b3d91]">Vox</span>
      </span>
    </span>
  );
}
