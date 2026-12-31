"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import Icon from "@/components/ui/icons";
import type { MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { countUnread, isOwnLink, keepDevice, useUnread } from "@/lib/businessNotices";
import { listChecks } from "@/lib/businessWatch";
import { watches } from "./checksPage";

const EVERY_MS = 45_000;
export const NOTICES = "/business/notices";

/** The bell with the number of new notes. */
export function Bell({ phone = false }: { phone?: boolean }) {
  const unread = useUnread();
  const on = usePathname().startsWith(NOTICES);
  const label = unread === 0 ? t("Notifications") : t`Notifications, ${unread} new`;
  return (
    <Link
      href={NOTICES}
      aria-label={label}
      aria-current={on ? "page" : undefined}
      className={phone ? "ui-focus m-round relative" : `ui-focus relative grid size-8 place-items-center rounded-[9px] hover:bg-card-strip ${on ? "bg-card-strip" : ""}`}
    >
      <Icon name="bell" size={phone ? 20 : 18} strokeWidth={1.6} />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className={`absolute grid h-[16px] min-w-[16px] place-items-center rounded-full bg-bad-bg px-1 text-[10.5px] font-semibold leading-none tabular-nums text-bad ${phone ? "right-0 top-0" : "-right-0.5 -top-0.5"}`}
        >
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

/** Keeps the number fresh, keeps this phone ringing, and opens what a link names. Draws nothing. */
export function BellWork({ business }: { business: MyBusiness }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const version = useStockVersion();
  const userId = business.me.user_id;
  const mayCheck = watches(business);

  useEffect(() => {
    const look = () => {
      if (!document.hidden) void countUnread();
    };
    look();
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [version]);

  useEffect(() => void keepDevice(userId), [userId]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // a tap on a message while the app is open
    const open = ({ data }: MessageEvent<{ type?: unknown; link?: unknown } | null>) => {
      if (data?.type === "dyna-business-open" && isOwnLink(data.link)) router.push(data.link);
    };
    navigator.serviceWorker.addEventListener("message", open);
    return () => navigator.serviceWorker.removeEventListener("message", open);
  }, [router]);

  const sale = numberOf(pathname === "/business/sales" ? params.get("open") : null);
  const check = numberOf(pathname === "/business/checks" && mayCheck ? params.get("sale") : null);
  useEffect(() => {
    if (sale === null && check === null) return;
    // the address loses the number, so the same link opens it again
    router.replace(pathname);
    if (sale !== null) openDialog({ kind: "sale", no: sale });
    else if (check !== null) {
      listChecks({ state: "all", member: null, no: check, offset: 0 }).then(
        ({ rows }) => rows[0] !== undefined && openDialog({ kind: "check", check: rows[0] }),
        () => undefined,
      );
    }
  }, [sale, check, pathname, router]);
  return null;
}

const numberOf = (text: string | null) => (text !== null && /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null);
