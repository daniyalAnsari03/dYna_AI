"use client";

import Link from "@/components/ui/PageLink";
import RecentTasks, { type RecentTasksProps } from "@/components/chat/RecentTasks";
import { CHAT_COPY } from "@/components/chat/constants";
import Icon from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import { openPanel } from "@/lib/panels";

type MobileSidebarProps = RecentTasksProps & {
  onNewTask: () => void;
  onClose: () => void;
};

/** The phone drawer: recent tasks, and Settings, Search and New at the bottom. */
export default function MobileSidebar({ onNewTask, onClose, ...recent }: MobileSidebarProps) {
  const open = (panel: "settings" | "search") => {
    onClose();
    openPanel(panel);
  };
  return (
    <aside
      className="m-text ui-side-edge flex h-full w-full flex-col px-6 pt-[calc(var(--m-top)+4px)] text-[16px]"
      style={{ background: "var(--m-side)", boxShadow: "var(--m-side-shadow)" }}
    >
      <Link href="/" className="ui-focus flex w-fit shrink-0 rounded">
        <LogoText size={30} />
      </Link>
      <Link
        href="/business"
        className="ui-focus -mx-2.5 mt-3 flex h-12 shrink-0 items-center gap-3 rounded-[14px] px-2.5"
      >
        <Icon name="shop" size={20} />
        <span className="flex-1">Business</span>
        <span className="rounded-full bg-card-icon-bg px-[9px] py-0.5 text-[11.5px] font-medium">New</span>
      </Link>
      <RecentTasks {...recent} />
      <div className="absolute inset-x-4 bottom-9 flex items-center gap-[9px]">
        <button
          type="button"
          aria-label="Settings"
          onClick={() => open("settings")}
          className="ui-focus m-round"
          style={{ background: "var(--m-side-round)" }}
        >
          <Icon name="gear" size={21} />
        </button>
        <button
          type="button"
          onClick={() => open("search")}
          className="ui-focus h-11 min-w-0 flex-1 rounded-[22px] pl-[18px] text-left text-text-secondary"
          style={{ background: "var(--m-side-round)" }}
        >
          Search
        </button>
        <button
          type="button"
          aria-label={CHAT_COPY.newTask}
          onClick={onNewTask}
          className="ui-focus m-round is-main"
        >
          <Icon name="compose" size={20} />
        </button>
      </div>
    </aside>
  );
}
