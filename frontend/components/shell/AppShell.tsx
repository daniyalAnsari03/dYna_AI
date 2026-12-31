"use client";

import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import SidePanel from "@/components/panel/SidePanel";
import { useTaskHistory } from "@/components/chat/hooks";
import Sidebar from "@/components/chat/Sidebar";
import { ShowSidebarButton } from "@/components/chat/SidebarToggle";
import { useTaskActions, type TaskActions } from "@/components/chat/useTaskActions";
import { forgetTurns } from "@/components/chat/turnCache";
import SearchDialog from "@/components/search/SearchDialog";
import { loadChatLocks, useChatLocks } from "@/lib/chatLocks";
import { closeDrawer, closePanel, openDrawer, useDrawer, usePanel } from "@/lib/panels";
import { leavesPage, onPhone } from "@/lib/phoneGo";
import { useSidebarVisibility } from "@/lib/sidebarVisibility";
import { getDisplayTasks, useTaskPreferences, type DisplayTask } from "@/lib/taskPreferences";
import type { TaskListItem } from "@/lib/types";
import MobileSidebar from "./MobileSidebar";
import PanelHost from "./PanelHost";
import PhoneDrawer from "./PhoneDrawer";

export type ShellData = {
  tasks: TaskListItem[];
  displayTasks: DisplayTask[];
  /** the locked chats while the PIN is open; they are in no other list */
  lockedTasks: DisplayTask[];
  lockedCount: number;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  actions: TaskActions;
};

/** History and task actions behind the sidebar, shared with the page. */
export function useShellData(onDeleted?: (rows: DisplayTask[]) => void): ShellData {
  const { tasks: open, loading, error, refresh: refreshHistory } = useTaskHistory();
  const locks = useChatLocks();
  const refresh = useCallback(async () => {
    await Promise.all([refreshHistory(), loadChatLocks()]);
  }, [refreshHistory]);
  useEffect(() => void loadChatLocks(), []);
  // the PIN time is over: the text of these chats leaves the page
  useEffect(() => {
    if (locks.until === null && locks.ids.length > 0) forgetTurns(locks.ids);
  }, [locks.until, locks.ids]);
  // each list is newest first, and a chat is in one of them only
  const tasks = useMemo(
    () => (locks.tasks.length === 0 ? open : [...open, ...locks.tasks]),
    [open, locks.tasks],
  );
  const preferences = useTaskPreferences();
  const displayTasks = useMemo(() => getDisplayTasks(open, preferences), [open, preferences]);
  const lockedTasks = useMemo(
    () => getDisplayTasks(locks.tasks, preferences).map((task) => ({ ...task, locked: true })),
    [locks.tasks, preferences],
  );
  const actions = useTaskActions({ refresh, onDeleted });
  return { tasks, displayTasks, lockedTasks, lockedCount: locks.count, loading, error, refresh, actions };
}

type Shell = { openDrawer: () => void };
const ShellContext = createContext<Shell>({ openDrawer: () => {} });
export const useShell = () => useContext(ShellContext);

/** A popup, or the drawer, never stays open over another page. */
function CloseOnNavigation() {
  const search = useSearchParams();
  const key = `${usePathname()}?${search.get("run") ?? ""}`;
  useEffect(
    () => () => {
      closePanel();
      closeDrawer();
    },
    [key],
  );
  return null;
}

type AppShellProps = {
  data: ShellData;
  activeId?: string | null;
  isNew?: boolean;
  pending?: boolean;
  onNewTask: () => void;
  onSelectTask: (task: DisplayTask) => void;
  children: ReactNode;
};

/** Sidebar, phone drawer, popups and dialogs around every signed-in page. */
export default function AppShell({
  data,
  activeId = null,
  isNew = false,
  pending = false,
  onNewTask,
  onSelectTask,
  children,
}: AppShellProps) {
  const sidebarVisible = useSidebarVisibility();
  const panel = usePanel();
  const drawerOpen = useDrawer();
  const shell = useMemo<Shell>(() => ({ openDrawer }), []);

  const uncover = () => {
    // from another page they go when the chat is there (CloseOnNavigation), not before
    if (onPhone() && leavesPage("/new")) return;
    closeDrawer();
    closePanel();
  };
  const newTask = () => {
    uncover();
    onNewTask();
  };
  const selectTask = (task: DisplayTask) => {
    uncover();
    onSelectTask(task);
  };

  const recent = {
    tasks: data.displayTasks,
    loading: data.loading,
    error: data.error,
    onRetry: () => void data.refresh(),
    activeId,
    onSelect: selectTask,
    onPin: data.actions.pin,
    onRename: data.actions.rename,
    onDelete: data.actions.remove,
    onShare: data.actions.share,
    onLock: data.actions.lock,
    lockedTasks: data.lockedTasks,
    lockedCount: data.lockedCount,
    onLockedChats: data.actions.openLocked,
  };

  return (
    <ShellContext.Provider value={shell}>
      <div className="ui chat-page relative flex h-dvh w-full overflow-hidden text-[15px] text-text">
        {sidebarVisible && (
          <div className="relative z-20 hidden h-full w-[300px] shrink-0 lg:block">
            <Sidebar {...recent} isNew={isNew} pending={pending} onNewTask={newTask} />
          </div>
        )}

        <PhoneDrawer open={drawerOpen} label="Recent tasks" onClose={closeDrawer}>
          <MobileSidebar {...recent} onNewTask={newTask} onClose={closeDrawer} />
        </PhoneDrawer>

        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden max-lg:[background:var(--m-page)]">
          <ShowSidebarButton />
          {children}
        </main>
        <SidePanel />

        <SearchDialog
          open={panel?.name === "search"}
          tasks={data.displayTasks}
          loading={data.loading}
          onClose={closePanel}
          onSelect={selectTask}
        />
        {data.actions.dialog}
        <Suspense fallback={null}>
          <PanelHost />
          <CloseOnNavigation />
        </Suspense>
      </div>
    </ShellContext.Provider>
  );
}
