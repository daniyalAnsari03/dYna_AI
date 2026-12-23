"use client";

import type { ComponentProps, ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import MobileNav, { type MobilePage as PageName } from "./MobileNav";

/** One of the round buttons at the top of a phone page. */
export function RoundButton({
  icon,
  label,
  size = 20,
  className = "",
  ...rest
}: { icon: IconName; label: string; size?: number } & Omit<ComponentProps<"button">, "children">) {
  return (
    <button type="button" aria-label={label} className={`ui-focus m-round ${className}`} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

/** The buttons over a phone page; they stay while the page below scrolls. */
export function MobileBar({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-x-4 top-[var(--m-top)] z-[4] flex h-11 items-center gap-2">
      {children}
    </div>
  );
}

/**
 * A phone page: its bar on top, the content that scrolls and, on the four main
 * pages, the icon row. "sheet" puts the content on the rounded sheet.
 */
export default function MobilePage({
  bar,
  nav,
  sheet = false,
  children,
}: {
  bar: ReactNode;
  nav?: PageName;
  sheet?: boolean;
  children: ReactNode;
}) {
  const end = nav === undefined ? "pb-8" : "pb-[100px]";
  // the rows end above the icon row instead of running under it
  const fade =
    nav === undefined
      ? undefined
      : { maskImage: "linear-gradient(to top, transparent 70px, #000 84px)" };
  return (
    <div className="m-panel m-page absolute inset-0 overflow-hidden text-[16px]">
      <MobileBar>{bar}</MobileBar>
      {sheet ? (
        <div className="m-sheet">
          <div
            className={`chat-scrollbar h-full overflow-y-auto overflow-x-hidden overscroll-contain ${end}`}
            style={fade}
          >
            {children}
          </div>
        </div>
      ) : (
        <div
          className={`chat-scrollbar absolute inset-x-0 bottom-0 top-[calc(var(--m-top)+44px)] overflow-y-auto overflow-x-hidden overscroll-contain pt-3 ${end}`}
          style={fade}
        >
          {children}
        </div>
      )}
      {nav !== undefined && <MobileNav active={nav} />}
    </div>
  );
}
