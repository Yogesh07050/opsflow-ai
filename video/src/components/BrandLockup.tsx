import { colors, fonts } from "../theme";

/** The app's mark: a flow of three nodes, drawn as an inline SVG so it scales crisply. */
export function BrandMark({ size = 28, radius = 8 }: { size?: number; radius?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `linear-gradient(135deg, ${colors.accentStrong}, ${colors.accentDeep})`,
        boxShadow: "0 6px 18px rgba(79, 70, 229, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="6" height="6" rx="1.5" />
        <rect x="15" y="15" width="6" height="6" rx="1.5" />
        <path d="M9 6h4a3 3 0 0 1 3 3v6" />
        <path d="M3 18h4" />
        <circle cx="6" cy="18" r="0.4" />
      </svg>
    </div>
  );
}

interface BrandLockupProps {
  opacity?: number;
}

/** Small top-left lockup shown during product chapters (mirrors the reference film). */
export function BrandLockup({ opacity = 1 }: BrandLockupProps) {
  return (
    <div
      style={{
        position: "absolute",
        left: 56,
        top: 44,
        display: "flex",
        alignItems: "center",
        gap: 12,
        opacity,
        fontFamily: fonts.sans,
      }}
    >
      <BrandMark size={26} radius={7} />
      <span style={{ color: colors.textSoft, fontSize: 13, fontWeight: 600, letterSpacing: "0.24em" }}>
        OPSFLOW AI
      </span>
    </div>
  );
}
