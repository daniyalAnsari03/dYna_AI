import type { ReactNode } from "react";

const CUT = "var(--m-nav-on)";

/** Around a piece in front of another one, when both are filled. */
const gap = { stroke: CUT, strokeWidth: 4.5 };

const FRONT = "M2.8 18.9a6 6 0 0 1 12 0 1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5z";

/** Outline and filled drawing of each page in the phone's bottom row, in the style of the row of dYna (MobileNav). */
function shapes(page: string, on: boolean): ReactNode {
  const fill = on ? "currentColor" : "none";
  const line = on ? CUT : "currentColor";
  switch (page) {
    // a house with a round door
    case "/business":
      return (
        <>
          <path
            fill={fill}
            d="M10.8 3.9 4.1 9.3a2 2 0 0 0-.7 1.8l.9 7.6a2 2 0 0 0 2 1.8h11.4a2 2 0 0 0 2-1.8l.9-7.6a2 2 0 0 0-.7-1.8l-6.7-5.4a1.9 1.9 0 0 0-2.4 0z"
          />
          <path stroke={line} d="M9.4 20.3v-4a2.6 2.6 0 0 1 5.2 0v4" />
        </>
      );
    // a bill, and a coin in front of it
    case "/business/sales":
      return (
        <>
          <path
            fill={fill}
            d="M15.6 9.6 15 5a1.5 1.5 0 0 0-1.7-1.3l-8 1.1A1.5 1.5 0 0 0 4 6.5l1.7 12.7 2-1.6 2.2 1.1"
          />
          <path stroke={line} d="m7.6 8.6 4.2-.6M8.1 12l2-.3" />
          {on && <circle cx="16" cy="16.2" r="4.6" {...gap} />}
          <circle cx="16" cy="16.2" r="4.6" fill={fill} />
          <path stroke={line} d="M16 14.7v3" />
        </>
      );
    // a box with its lid lifted
    case "/business/products":
      return (
        <>
          <path fill={fill} d="M5 12.2h14v6.3a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
          <path
            fill={fill}
            d="m4.2 6.5 13.9-2.9a1.3 1.3 0 0 1 1.5 1l.3 1.2a1.3 1.3 0 0 1-1 1.5L5 10.2a1.3 1.3 0 0 1-1.5-1l-.3-1.2a1.3 1.3 0 0 1 1-1.5z"
          />
          <path stroke={line} d="M10 15.6h4" />
        </>
      );
    // a wallet, and a note that looks out of it
    case "/business/cash":
      return (
        <>
          <path fill={fill} d="M6.4 8 6 6.3a1.3 1.3 0 0 1 1-1.5l8.2-1.7a1.3 1.3 0 0 1 1.5 1L17.5 8" />
          {on && <rect x="3.3" y="8" width="17.4" height="12.5" rx="2.4" {...gap} />}
          <rect x="3.3" y="8" width="17.4" height="12.5" rx="2.4" fill={fill} />
          <path stroke={line} d="M20.7 12.2h-4a2.05 2.05 0 0 0 0 4.1h4" />
        </>
      );
    // two people, one in front
    case "/business/customers":
      return (
        <>
          {on ? (
            <>
              <circle cx="15.4" cy="8" r="3.1" fill={fill} />
              <path fill={fill} d="M12 20.4h7.7a1.5 1.5 0 0 0 1.5-1.7 5.6 5.6 0 0 0-8-4.4z" />
              <circle cx="8.8" cy="7.4" r="3.6" {...gap} />
              <path {...gap} d={FRONT} />
            </>
          ) : (
            <path d="M15.2 4.9a3.1 3.1 0 0 1 .3 6.1M17.4 14.2a5.3 5.3 0 0 1 3.8 4.5 1.5 1.5 0 0 1-1.5 1.7h-1.3" />
          )}
          <circle cx="8.8" cy="7.4" r="3.6" fill={fill} />
          <path fill={fill} d={FRONT} />
        </>
      );
    // four small tiles, one turned: everything else
    default:
      return (
        <>
          <rect x="4" y="4" width="6.6" height="6.6" rx="2" fill={fill} />
          <rect x="4" y="13.4" width="6.6" height="6.6" rx="2" fill={fill} />
          <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="2" fill={fill} />
          <rect x="13.6" y="3.8" width="6.2" height="6.2" rx="1.9" fill={fill} transform="rotate(45 16.7 6.9)" />
        </>
      );
  }
}

/** The icon of a page in the bottom row; "more" is the button at its end. */
export default function PillIcon({ page, on }: { page: string; on: boolean }) {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="block"
    >
      {shapes(page, on)}
    </svg>
  );
}
