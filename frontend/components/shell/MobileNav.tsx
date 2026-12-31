"use client";

import { useReady } from "@/components/ui/PageLink";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { closePanel, openPanel } from "@/lib/panels";
import { knownConnectors, refreshConnectors } from "@/lib/useConnectors";

export type MobilePage = "chat" | "employees" | "connectors" | "approvals";

const CUT = "var(--m-nav-on)";

/** Outline and filled drawing of each icon (docs/ui-final 52 and 53). */
function shapes(page: MobilePage, on: boolean): ReactNode {
  const fill = on ? "currentColor" : "none";
  switch (page) {
    case "chat":
      return (
        <g fill={fill} strokeWidth={on ? 0.6 : 1.5}>
          <path d="M3 16.5 4.3 14.2A7.2 7.2 0 1 1 16.6 8.3 7.1 7.1 0 0 0 9.6 16.5z" />
          <path d="M21 20.5H16.3a4.9 4.9 0 1 1 4.2-2.4z" />
        </g>
      );
    case "employees":
      return (
        <>
          <path d="M8.5 3.5h7M6.5 6.8h11" />
          <path
            fill={fill}
            d="M5.7 10h12.6a1.3 1.3 0 0 1 1.3 1.5l-1.1 7.6a1.5 1.5 0 0 1-1.5 1.3H7a1.5 1.5 0 0 1-1.5-1.3l-1.1-7.6A1.3 1.3 0 0 1 5.7 10z"
          />
        </>
      );
    case "connectors":
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2.5" fill={fill} />
          <path
            d="m10 9.5-2.5 2.5 2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"
            stroke={on ? CUT : "currentColor"}
          />
        </>
      );
    case "approvals":
      return (
        <>
          <path
            fill={fill}
            d="M10.3 7 10.5 5a1.5 1.5 0 0 1 1.7-1.4l6.6.8a1.5 1.5 0 0 1 1.3 1.7l-1.2 9.4a1.5 1.5 0 0 1-1.7 1.3l-3-.3"
          />
          <path
            fill={fill}
            stroke={on ? CUT : "currentColor"}
            d="M4.5 8.3l6.8-.7A1.5 1.5 0 0 1 13 9l1 9.6a1.5 1.5 0 0 1-1.4 1.6l-5.8.6a1.5 1.5 0 0 1-1.6-1.4L3.2 9.9a1.5 1.5 0 0 1 1.3-1.6z"
          />
        </>
      );
  }
}

const PAGES: readonly { page: MobilePage; label: string }[] = [
  { page: "chat", label: "Chat" },
  { page: "employees", label: "AI Employees" },
  { page: "connectors", label: "Connectors" },
  { page: "approvals", label: "Approval Center" },
];

/** The icon row at the bottom of a phone page. */
export default function MobileNav({ active }: { active: MobilePage }) {
  const router = useRouter();
  const pathname = usePathname();

  const ready = useReady();
  const address: Partial<Record<MobilePage, string>> = { chat: "/new", connectors: "/connectors" };

  // the list of connectors is here before somebody presses; its own page asks for it itself
  useEffect(() => {
    if (active !== "connectors" && knownConnectors() === null) void refreshConnectors();
  }, [active]);

  const go = (page: MobilePage) => {
    if (page === active) return;
    if (page === "employees" || page === "approvals") {
      openPanel(page);
      return;
    }
    const onConnectors = pathname.startsWith("/connectors");
    // an open panel stays until the other page is there, so the page under it is not seen in between
    if (page === "chat" && onConnectors) router.push("/new");
    else if (page === "connectors" && !onConnectors) router.push("/connectors");
    // the chat or the connectors are the page under the open panel
    else closePanel();
  };

  return (
    <nav aria-label="Pages" className="m-nav absolute inset-x-7 bottom-6 z-[3] flex h-[46px]">
      {PAGES.map(({ page, label }) => {
        const on = page === active;
        return (
          <button
            key={page}
            type="button"
            aria-label={label}
            aria-current={on ? "page" : undefined}
            {...(page !== active && address[page] !== undefined ? ready(address[page]) : {})}
            onClick={() => go(page)}
            className="ui-focus grid flex-1 place-items-center rounded-[24px] transition-colors duration-150 ease-out"
            style={{
              color: on ? "var(--m-nav-on-text)" : "var(--m-nav)",
              background: on ? "var(--m-nav-on)" : undefined,
            }}
          >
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
          </button>
        );
      })}
    </nav>
  );
}
