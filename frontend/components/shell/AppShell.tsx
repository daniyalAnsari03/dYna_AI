"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import SidePanel from "@/components/panel/SidePanel";
import { useTaskHistory } from "@/components/chat/hooks";
import Sidebar from "@/components/chat/Sidebar";
import { ShowSidebarButton } from "@/components/chat/SidebarToggle";
import { useTaskActions, type TaskActions } from "@/components/chat/useTaskActions";
import { forgetTurns } from "@/components/chat/turnCache";
import SearchDialog from "@/components/search/SearchDialog";
import { EASE_OUT } from "@/components/ui/Modal";
import { loadChatLocks, useChatLocks } from "@/lib/chatLocks";
import { closePanel, usePanel } from "@/lib/panels";
import { useSidebarVisibility } from "@/lib/sidebarVisibility";
import { getDisplayTasks, useTaskPreferences, type DisplayTask } from "@/lib/taskPreferences";
import type { TaskListItem } from "@/lib/types";
import MobileSidebar from "./MobileSidebar";
import PanelHost from "./PanelHost";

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

/** A popup never stays open over another page. */
function CloseOnNavigation() {
  const search = useSearchParams();
  const key = `${usePathname()}?${search.get("run") ?? ""}`;
  useEffect(() => closePanel, [key]);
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
  const reducedMotion = useReducedMotion();
  const out = reducedMotion ? 0.01 : 0.26;
  const sidebarVisible = useSidebarVisibility();
  const panel = usePanel();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shell = useMemo<Shell>(() => ({ openDrawer: () => setDrawerOpen(true) }), []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const newTask = () => {
    setDrawerOpen(false);
    closePanel();
    onNewTask();
  };
  const selectTask = (task: DisplayTask) => {
    setDrawerOpen(false);
    closePanel();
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

        <AnimatePresence>
          {drawerOpen && (
            <motion.div
              className="fixed inset-0 z-40 lg:hidden"
              // the panel and the dim inside carry the motion
              initial={{ opacity: 1 }}
              exit={{ opacity: 1, transition: { duration: out } }}
            >
              <motion.button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setDrawerOpen(false)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: reducedMotion ? 0.01 : 0.36, ease: EASE_OUT } }}
                exit={{ opacity: 0, transition: { duration: out, ease: EASE_OUT } }}
                className="absolute inset-0 bg-m-dim"
              />
              <motion.div
                role="dialog"
                aria-label="Recent tasks"
                initial={reducedMotion ? { opacity: 0 } : { x: "-100%" }}
                animate={{
                  ...(reducedMotion ? { opacity: 1 } : { x: 0 }),
                  transition: { duration: reducedMotion ? 0.01 : 0.36, ease: EASE_OUT },
                }}
                exit={{
                  ...(reducedMotion ? { opacity: 0 } : { x: "-100%" }),
                  transition: { duration: out, ease: EASE_OUT },
                }}
                className="relative h-full w-[min(344px,88vw)]"
              >
                <MobileSidebar {...recent} onNewTask={newTask} onClose={() => setDrawerOpen(false)} />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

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
