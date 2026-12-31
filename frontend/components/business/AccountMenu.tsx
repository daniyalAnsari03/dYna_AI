"use client";

import { t } from "@/lib/businessWords";
import { AnimatePresence, motion } from "framer-motion";
import Link from "@/components/ui/PageLink";
import { useEffect, useRef, useState } from "react";
import Icon from "@/components/ui/icons";
import { useMenuMotion } from "@/components/ui/PopMenu";
import { ROLE_LABEL, type Role } from "@/lib/business";
import { DarkLightSwitch } from "@/components/ui/TwoWaySwitch";
import LanguageSwitch from "./LanguageSwitch";
import { Avatar } from "./parts";

/** The shop at the bottom of the sidebar. Its menu opens above it and is as wide as it is. */
export default function AccountMenu({ name, role }: { name: string; role: Role }) {
  const menuMotion = useMenuMotion("bottom");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const line = <div role="separator" className="mx-1.5 my-1.5 border-t border-outline opacity-70" />;
  return (
    <div className="shrink-0 border-t border-side-line pt-2.5">
      <div ref={rootRef} className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-label={t`${name}, menu`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className={`ui-focus flex w-full items-center gap-2.5 rounded-[14px] border border-card-line px-2.5 py-2 text-left transition-colors duration-150 ease-out ${open ? "bg-[var(--side-on)]" : "bg-card"}`}
        >
          <Avatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{name}</span>
            <span className="mt-0.5 block text-[12.5px] text-text-secondary">{ROLE_LABEL[role]}</span>
          </span>
          <Icon name="chevronDown" size={15} className="text-text-secondary" />
        </button>
        <AnimatePresence>
          {open && (
            <motion.div
              role="menu"
              aria-label={t`${name}, menu`}
              {...menuMotion}
              className="ui-pop absolute inset-x-0 bottom-[calc(100%+6px)] z-50"
              style={{ transformOrigin: "bottom left" }}
            >
              {role === "owner" && (
                <>
                  <Link href="/business/settings" role="menuitem" className="ui-it" onClick={() => setOpen(false)}>
                    <Icon name="gear" size={17} />
                    {t("Business settings")}
                  </Link>
                  {line}
                </>
              )}
              <div className="flex h-11 items-center gap-3 pl-2.5 pr-2">
                <Icon name="sun" size={17} className="shrink-0" />
                <DarkLightSwitch label={t("Appearance")} dark={t("Dark")} light={t("Light")} />
              </div>
              <div className="flex h-11 items-center gap-3 pl-2.5 pr-2">
                <Icon name="globe" size={17} className="shrink-0" />
                <LanguageSwitch />
              </div>
              {line}
              <Link href="/new" role="menuitem" className="ui-it">
                <Icon name="chevronLeft" size={17} />
                {t("Back to dYna")}
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
