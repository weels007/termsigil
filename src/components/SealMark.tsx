/** The Termsigil wax seal, drawn as inline SVG in seal red. */

export function SealMark({ size = 64, ring = false }: { size?: number; ring?: boolean }) {
  if (ring) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        role="img"
        aria-label="Termsigil wax seal"
        className="seal-svg"
      >
        <defs>
          <path id="seal-ring" d="M60,60 m-46,0 a46,46 0 1,1 92,0 a46,46 0 1,1 -92,0" />
        </defs>
        <circle cx="60" cy="60" r="57" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="60" cy="60" r="34" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <text fontFamily="Georgia, 'Times New Roman', serif" fontSize="10.5" letterSpacing="3.5" fill="currentColor">
          <textPath href="#seal-ring" textLength="287" lengthAdjust="spacingAndGlyphs">TERMSIGIL · SEALED TERMS · PUBLIC VERDICT ·</textPath>
        </text>
        <path d="M42 46h36M60 46v30M46 76h28" stroke="currentColor" strokeWidth="5" fill="none" strokeLinecap="square" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Termsigil wax seal"
      className="seal-svg"
    >
      <circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="22.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M21 23h22M32 23v19M23 42h18" stroke="currentColor" strokeWidth="3.4" fill="none" strokeLinecap="square" />
    </svg>
  );
}
