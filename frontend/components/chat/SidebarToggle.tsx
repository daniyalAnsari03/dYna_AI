"use client";

import Icon from "@/components/ui/icons";
import { setSidebarVisible, useSidebarVisibility } from "@/lib/sidebarVisibility";
import { CHAT_COPY } from "./constants";

const CONTROL =
  "ui-focus hidden shrink-0 rounded text-text-secondary transition-colors duration-150 hover:text-text lg:block";

export function HideSidebarButton() {
  return (
    <button
      type="button"
      aria-label={CHAT_COPY.hideSidebar}
      title={CHAT_COPY.hideSidebar}
      onClick={() => setSidebarVisible(false)}
      className={CONTROL}
    >
      <Icon name="panel" size={20} />
    </button>
  );
}

/** Sits where the sidebar's own button was, so it opens and closes in place. */
export function ShowSidebarButton() {
  if (useSidebarVisibility()) return null;
  return (
    <button
      type="button"
      aria-label={CHAT_COPY.showSidebar}
      title={CHAT_COPY.showSidebar}
      onClick={() => setSidebarVisible(true)}
      className={`${CONTROL} absolute left-5 top-[18px] z-20`}
    >
      <Icon name="panel" size={20} />
    </button>
  );
}
