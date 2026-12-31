"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "@/components/ui/PageLink";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { ACCOUNT_MENU } from "@/components/chat/constants";
import { forgetTaskHistory } from "@/components/chat/hooks";
import { forgetTurns } from "@/components/chat/turnCache";
import Icon from "@/components/ui/icons";
import { useMenuMotion } from "@/components/ui/PopMenu";
import { useMarketplaceEnabled } from "@/lib/marketplaceStatus";
import { dropDevice, forgetNotices } from "@/lib/businessNotices";
import { forgetBusiness } from "@/lib/businessStore";
import { forgetLanguage } from "@/lib/businessWords";
import { closeLockedChats, forgetChatLocks } from "@/lib/chatLocks";
import { visibleNavItems } from "@/lib/navItems";
import { closePanel, openPanel } from "@/lib/panels";
import { closeSidePanel } from "@/lib/sidePanel";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { DarkLightSwitch } from "@/components/ui/TwoWaySwitch";
import { forgetConnectors } from "@/lib/useConnectors";
import LogoutDialog from "./LogoutDialog";

function displayName(user: User): string {
  const metadata = user.user_metadata;
  const candidates = [metadata?.full_name, metadata?.name, metadata?.user_name];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return user.email ?? "Account";
}

// kept between pages so the row does not blink while the session is re-read
let lastUser: User | null = null;

/** The signed-in user and Log out, used by the sidebar and mobile settings. */
export function useAccount() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(lastUser);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    const update = (next: User | null) => {
      lastUser = next;
      if (active) setUser(next);
    };
    void supabase.auth.getSession().then(({ data }) => update(data.session?.user ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) =>
      update(session?.user ?? null),
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  /** `next`: where the next person logs in to, for example an invite link */
  async function logout(next = "/login") {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    try {
      // the open locked chats close on the server too
      await closeLockedChats().catch(() => undefined);
      // this phone does not ring for a person who left; a bad network does not hold the log out
      await Promise.race([dropDevice().catch(() => undefined), new Promise((done) => setTimeout(done, 3000))]);
      await supabase.auth.signOut();
    } finally {
      // nothing of this user may stay for the next one on this browser tab
      lastUser = null;
      forgetTaskHistory();
      forgetTurns();
      forgetChatLocks();
      forgetConnectors();
      forgetBusiness();
      forgetLanguage();
      forgetNotices();
      closePanel();
      closeSidePanel();
      if (next === "/login") {
        router.replace(next);
        router.refresh();
      } else window.location.assign(next);
    }
  }

  const name = user ? displayName(user) : "";
  return {
    user,
    name,
    email: user?.email ?? name,
    letter: name.trim().charAt(0).toUpperCase() || "?",
    logout,
  };
}

/** Login row at the bottom of the sidebar, with its menu. */
export default function UserRow() {
  const { user, email, letter, logout } = useAccount();
  const marketplaceEnabled = useMarketplaceEnabled();
  const menuMotion = useMenuMotion("bottom");
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // the row keeps its height while the session is being read
  if (!user) return <div className="h-11" />;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`ui-it ${open ? "is-on" : ""}`}
        style={{ height: 44 }}
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-sel text-[12px]"
        >
          {letter}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">{email}</span>
        <Icon name="chevronDown" size={16} className="text-text-secondary" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            {...menuMotion}
            className="ui-pop absolute bottom-[62px] left-0 z-50 w-[290px]"
            style={{ transformOrigin: "bottom left" }}
          >
            {visibleNavItems(ACCOUNT_MENU, marketplaceEnabled).map((item) => {
              const content = (
                <>
                  <Icon name={item.icon} />
                  {item.label}
                </>
              );
              const panel = item.panel;
              return panel ? (
                <button
                  key={item.href}
                  type="button"
                  role="menuitem"
                  className="ui-it"
                  onClick={() => {
                    setOpen(false);
                    openPanel(panel);
                  }}
                >
                  {content}
                </button>
              ) : (
                <Link key={item.href} href={item.href} role="menuitem" className="ui-it">
                  {content}
                </Link>
              );
            })}
            <div className="mx-1 my-1.5 border-t border-input-line" />
            <div className="flex h-11 items-center gap-3 pl-2.5 pr-2">
              <Icon name="sun" className="shrink-0" />
              <DarkLightSwitch />
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setLeaving(true);
              }}
              className="ui-it text-bad"
            >
              <Icon name="logout" />
              Log out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <LogoutDialog open={leaving} onClose={() => setLeaving(false)} logout={logout} />
    </div>
  );
}
