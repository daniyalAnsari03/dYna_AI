"use client";

import Link from "@/components/ui/PageLink";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import UserRow from "@/components/auth/UserRow";
import Icon, { type IconName } from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import { openPanel } from "@/lib/panels";
import { CHAT_COPY } from "./constants";
import RecentTasks, { type RecentTasksProps } from "./RecentTasks";
import { HideSidebarButton } from "./SidebarToggle";

type SidebarProps = RecentTasksProps & {
  onNewTask: () => void;
  /** true on the empty chat page: "New" is the selected row */
  isNew: boolean;
  pending?: boolean;
};

/** The one sidebar: New, Search, Connectors, recent tasks, login row. */
export default function Sidebar({ onNewTask, isNew, pending = false, ...recent }: SidebarProps) {
  const pathname = usePathname();
  const onConnectors = pathname.startsWith("/connectors");

  const row = (icon: IconName, label: ReactNode) => (
    <>
      <Icon name={icon} />
      {label}
    </>
  );

  return (
    <aside
      aria-busy={pending}
      className="ui ui-side ui-side-edge flex h-full w-full flex-col px-2.5 pt-4 text-[15px]"
      style={{ background: "var(--side)" }}
    >
      <div className="flex shrink-0 items-center gap-3 px-2.5 pb-3.5">
        <HideSidebarButton />
        <Link href="/" className="ui-focus flex rounded">
          <LogoText />
        </Link>
      </div>

      <nav aria-label={CHAT_COPY.navigation} className="shrink-0">
        <button
          type="button"
          onClick={onNewTask}
          aria-current={isNew ? "page" : undefined}
          className={`ui-it ${isNew ? "is-on" : ""}`}
        >
          {row("plus", CHAT_COPY.newTask)}
        </button>
        <button type="button" onClick={() => openPanel("search")} className="ui-it">
          {row("search", "Search")}
        </button>
        <Link
          href="/connectors"
          aria-current={onConnectors ? "page" : undefined}
          className={`ui-it ${onConnectors ? "is-on" : ""}`}
        >
          {row("plug", "Connectors")}
        </Link>
        <Link href="/business" className="ui-it">
          <Icon name="shop" />
          <span className="flex-1">Business</span>
          <span className="rounded-full bg-card-icon-bg px-[9px] py-0.5 text-[11.5px] font-medium">New</span>
        </Link>
      </nav>

      <RecentTasks {...recent} />

      <div className="-mx-2.5 shrink-0 rounded-br-[27px] border-t border-side-line bg-side-foot p-2.5">
        <UserRow />
      </div>
    </aside>
  );
}
