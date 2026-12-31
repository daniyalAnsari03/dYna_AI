"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Icon from "./icons";
import { EASE_OUT } from "./Modal";

/** Enter 0.2s, leave 0.15s: shared by every small menu. */
export function useMenuMotion(from: "top" | "bottom" = "top", phone = false) {
  const reducedMotion = useReducedMotion();
  const hidden = reducedMotion
    ? { opacity: 0 }
    : { opacity: 0, scale: phone ? 0.94 : 0.96, y: (phone ? 8 : 6) * (from === "top" ? -1 : 1) };
  return {
    initial: hidden,
    animate: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: { duration: reducedMotion ? 0.01 : 0.2, ease: EASE_OUT },
    },
    exit: { ...hidden, transition: { duration: reducedMotion ? 0.01 : 0.15, ease: EASE_OUT } },
  };
}

export type PopMenuItem = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void | Promise<void>;
  disabled?: boolean;
  /** small text below the label */
  hint?: string;
  /** set on menus where one choice is active */
  checked?: boolean;
  /** a line above this item */
  separated?: boolean;
  /** small text above this item, for a second group */
  title?: string;
  /** red, for deleting */
  danger?: boolean;
  /** the menu stays open; its items change to the next step */
  keepOpen?: boolean;
  /** the menu stays a moment and shows this instead of the label */
  done?: string;
};

/** Height of the line between two groups, with its space. */
const LINE = 13;

type PopMenuProps = {
  items: PopMenuItem[];
  children: ReactNode;
  triggerClassName?: string;
  label?: string;
  /** small text above the items */
  heading?: string;
  width?: number;
  align?: "start" | "end";
  gap?: number;
  /** a longer menu scrolls inside */
  maxHeight?: number;
  disabled?: boolean;
  /** right before the menu opens, for example to go back to its first step */
  onOpen?: () => void;
  /** the cursor stays where it is, so the keyboard of a phone stays open */
  keepFocus?: boolean;
};

/** A button (usually three dots) that opens a small menu of actions. */
export default function PopMenu({
  items,
  children,
  triggerClassName = "",
  label,
  heading,
  width = 170,
  align = "end",
  gap = 6,
  maxHeight,
  disabled = false,
  onOpen,
  keepFocus = false,
}: PopMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top?: number; bottom?: number; room?: number; left: number; up: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [finished, setFinished] = useState<string | null>(null);
  const whole =
    items.reduce((sum, item) => sum + (item.hint ? 58 : 38) + (item.separated ? LINE : 0) + (item.title ? 28 : 0), 14) + (heading ? 28 : 0);
  const height = Math.min(whole, maxHeight ?? whole);
  const menuMotion = useMenuMotion(position?.up ? "bottom" : "top");

  useEffect(() => {
    if (finished === null) return;
    const timer = setTimeout(() => {
      setOpen(false);
      setFinished(null);
    }, 900);
    return () => clearTimeout(timer);
  }, [finished]);

  const choose = async (item: PopMenuItem) => {
    if (item.keepOpen) {
      void item.onSelect();
      return;
    }
    if (item.done === undefined) {
      setOpen(false);
      void item.onSelect();
      return;
    }
    try {
      await item.onSelect();
      setFinished(item.label);
    } catch {
      setOpen(false);
    }
  };

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const up = rect.bottom + gap + height > window.innerHeight - 8;
    const left = align === "end" ? rect.right - width : rect.left;
    const room = rect.top - gap - 8;
    setPosition({
      up,
      // upwards it stands on its button, however high it turns out
      ...(!up ? { top: rect.bottom + gap } : room >= Math.min(height, 200) ? { bottom: window.innerHeight - rect.top + gap, room } : { top: 8 }),
      left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
    });
  }, [align, gap, height, width]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // the popup below must stay open
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const frame = requestAnimationFrame(() => keepFocus ||
      menuRef.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true }),
    );
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place, keepFocus]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [],
    );
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(current + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-open={open}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          place();
          if (!open) onOpen?.();
          setOpen((current) => !current);
        }}
        className={triggerClassName}
      >
        {children}
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && position && (
              <motion.div
                ref={menuRef}
                role="menu"
                aria-label={label}
                {...menuMotion}
                onKeyDown={onMenuKeyDown}
                style={{
                  position: "fixed",
                  top: position.top,
                  bottom: position.bottom,
                  left: position.left,
                  width,
                  ...(maxHeight === undefined && position.room === undefined ? {} : { maxHeight: Math.min(maxHeight ?? Infinity, position.room ?? Infinity) }),
                  transformOrigin: `${position.up ? "bottom" : "top"} ${align === "end" ? "right" : "left"}`,
                }}
                className={`ui ui-pop z-[90] ${maxHeight === undefined && (position.room === undefined || position.room >= height) ? "" : "chat-scrollbar overflow-y-auto overscroll-contain"}`}
              >
                {heading && (
                  <p className="px-2.5 pb-1.5 pt-2 text-[12px] text-text-secondary">{heading}</p>
                )}
                {items.map((item) => (
                  <Fragment key={item.label}>
                  {item.separated && (
                    <div role="separator" className="mx-2.5 my-1.5 border-t border-outline opacity-70" />
                  )}
                  {item.title && (
                    <p className="px-2.5 pb-1.5 pt-2 text-[12px] text-text-secondary">{item.title}</p>
                  )}
                  <button
                    type="button"
                    role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                    aria-checked={item.checked}
                    disabled={item.disabled}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void choose(item);
                    }}
                    className={`ui-it ${item.danger ? "text-bad" : ""} ${item.hint ? "!h-auto !whitespace-normal !py-2" : ""}`}
                  >
                    {finished === item.label ? <Icon name="check" size={16} /> : item.icon}
                    {item.checked === undefined ? (
                      <span role={finished === item.label ? "status" : undefined}>
                        {finished === item.label ? item.done : item.label}
                      </span>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1">
                          {item.label}
                          {item.hint && (
                            <span className="mt-0.5 block text-[12px] text-text-secondary">
                              {item.hint}
                            </span>
                          )}
                        </span>
                        {item.checked && <Icon name="check" size={16} />}
                      </>
                    )}
                  </button>
                  </Fragment>
                ))}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
