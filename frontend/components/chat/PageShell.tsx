"use client";

import { useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import AppShell, { useShellData } from "@/components/shell/AppShell";
import { useShell } from "@/components/shell/shellContext";
import type { MobilePage as PageName } from "@/components/shell/MobileNav";
import MobilePage, { RoundButton } from "@/components/shell/MobilePage";
import { openPanel } from "@/lib/panels";
import type { DisplayTask } from "@/lib/taskPreferences";
import { useIsPhone } from "@/lib/useIsPhone";

/** Phones: the same content on the sheet, under the menu and search buttons. */
function PhoneSheet({ nav, children }: { nav?: PageName; children: ReactNode }) {
  const { openDrawer } = useShell();
  return (
    <MobilePage
      sheet
      nav={nav}
      bar={
        <>
          <RoundButton icon="menu" label="Open sidebar" onClick={openDrawer} />
          <span className="flex-1" />
          <RoundButton icon="search" label="Search" onClick={() => openPanel("search")} />
        </>
      }
    >
      <div className="px-5 pt-6">{children}</div>
    </MobilePage>
  );
}

/** The app shell around a page other than the chat (Connectors, ...). */
export default function PageShell({
  children,
  width = 960,
  nav = "connectors",
  phonePage,
  dialogs,
}: {
  children: ReactNode;
  width?: number;
  /** phones: the filled icon of the icon row; null leaves the row out */
  nav?: PageName | null;
  /** phones: a page drawn on its own instead of the children */
  phonePage?: ReactNode;
  dialogs?: ReactNode;
}) {
  const phone = useIsPhone();
  const router = useRouter();
  const data = useShellData();
  const newTask = useCallback(() => router.push("/new"), [router]);
  const selectTask = useCallback(
    (task: DisplayTask) => router.push(`/new?run=${encodeURIComponent(task.id)}`),
    [router],
  );

  return (
    <AppShell data={data} onNewTask={newTask} onSelectTask={selectTask}>
      {phone ? (
        (phonePage ?? <PhoneSheet nav={nav ?? undefined}>{children}</PhoneSheet>)
      ) : (
        // hidden on phones until the page knows that it is on one
        <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-10 pb-10 max-lg:hidden">
          <div className="mx-auto w-full pt-9" style={{ maxWidth: width }}>
            {children}
          </div>
        </div>
      )}
      {dialogs}
    </AppShell>
  );
}
