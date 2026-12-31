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

/** The way back, on top of the content; the place on the left of the bar belongs to the menu. */
export function BackRow({ label = "Back", disabled, className = "", onClick }: { label?: string; disabled?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`ui-focus flex h-10 w-fit shrink-0 items-center gap-2 rounded-lg pr-3 text-[15px] text-text-secondary active:opacity-75 disabled:opacity-50 ${className}`}
    >
      <Icon name="arrowLeft" size={17} />
      {label}
    </button>
  );
}

/** The field of a search page, right of the menu button; its cross ends the search. */
export function SearchBar({ closeLabel, onClose, ...rest }: { closeLabel: string; onClose: () => void } & ComponentProps<"input">) {
  return (
    <label className="ml-px flex h-11 min-w-0 flex-1 items-center gap-3.5 rounded-[22px] bg-m-round pl-[15px]">
      <Icon name="search" size={20} className="text-text-secondary" />
      <input
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-secondary placeholder:opacity-100"
        {...rest}
      />
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="ui-focus -ml-3.5 grid size-11 shrink-0 place-items-center rounded-full text-text-secondary active:opacity-75"
      >
        <Icon name="close" size={18} />
      </button>
    </label>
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
            <div className="m-enter">{children}</div>
          </div>
        </div>
      ) : (
        <div
          className={`chat-scrollbar absolute inset-x-0 bottom-0 top-[calc(var(--m-top)+44px)] overflow-y-auto overflow-x-hidden overscroll-contain pt-3 ${end}`}
          style={fade}
        >
          <div className="m-enter">{children}</div>
        </div>
      )}
      {nav !== undefined && <MobileNav active={nav} />}
    </div>
  );
}
