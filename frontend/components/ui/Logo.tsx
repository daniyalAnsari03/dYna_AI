import type { CSSProperties } from "react";

/** The three-dot mark of the approved design. */
export function LogoMark({
  width = 120,
  height = 112,
  dot = 14,
  className = "",
}: {
  width?: number;
  height?: number;
  dot?: number;
  className?: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 120 112"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
    >
      <g fill="var(--logo)">
        <circle cx="60" cy="20" r={dot} />
        <circle cx="18" cy="88" r={dot} />
        <circle cx="98" cy="91" r={dot} />
      </g>
    </svg>
  );
}

/** "dYna" with the orange serif Y, and optionally the small "AI". */
export function LogoText({
  size = 29,
  ai,
  className = "",
  style,
}: {
  size?: number;
  /** font size of the small "AI" after the name; omitted when not set */
  ai?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-label="dYna"
      className={`whitespace-nowrap font-medium tracking-[-0.5px] ${className}`}
      style={{ fontSize: size, ...style }}
    >
      d<b className="font-serif font-normal text-logo">Y</b>na
      {ai !== undefined && (
        <>
          {" "}
          <span className="font-serif font-normal text-text-secondary" style={{ fontSize: ai }}>
            AI
          </span>
        </>
      )}
    </span>
  );
}
