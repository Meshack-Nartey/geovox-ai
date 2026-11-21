export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0b3d91" />
      <path d="M16 6.5c-4.4 0-8 3.4-8 7.7 0 5.7 8 11.3 8 11.3s8-5.6 8-11.3c0-4.3-3.6-7.7-8-7.7z" fill="#fff" />
      <rect x="12.2" y="11.8" width="1.6" height="4.8" rx=".8" fill="#0b3d91" />
      <rect x="15.2" y="9.8" width="1.6" height="8.8" rx=".8" fill="#0b3d91" />
      <rect x="18.2" y="11.8" width="1.6" height="4.8" rx=".8" fill="#0b3d91" />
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
