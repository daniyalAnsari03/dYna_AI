"use client";

import { Pin } from "lucide-react";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import SkeletonBar, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { useChatLocks } from "@/lib/chatLocks";
import type { DisplayTask } from "@/lib/taskPreferences";
import { CHAT_COPY } from "./constants";
import TaskMenu from "./TaskMenu";

export type RecentTasksProps = {
  tasks: DisplayTask[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  activeId: string | null;
  onSelect: (task: DisplayTask) => void;
  onPin: (task: DisplayTask) => void;
  onRename: (task: DisplayTask) => void;
  onDelete: (tasks: DisplayTask[]) => void;
  onShare: (task: DisplayTask) => void;
  onLock: (task: DisplayTask) => void;
  /** only while the PIN is open */
  lockedTasks: DisplayTask[];
  lockedCount: number;
  onLockedChats: () => void;
};

const SKELETON_WIDTHS = [74, 78, 65, 60, 63, 84, 96, 93, 90, 75];

export default function RecentTasks({
  tasks,
  loading,
  error,
  onRetry,
  activeId,
  onSelect,
  onPin,
  onRename,
  onDelete,
  onShare,
  onLock,
  lockedTasks,
  lockedCount,
  onLockedChats,
}: RecentTasksProps) {
  const expanded = useChatLocks().expanded && lockedTasks.length > 0;
  const [selection, setSelection] = useState<string[] | null>(null);
  const ready = tasks.length > 0 && !loading && error === null;
  const selecting = selection !== null && ready;
  const selected = tasks.filter((task) => selection?.includes(task.rootId ?? task.id));

  const toggle = (id: string) =>
    setSelection((current) =>
      current?.includes(id) ? current.filter((key) => key !== id) : [...(current ?? []), id],
    );
  const remove = (items: DisplayTask[]) => {
    if (items.length) onDelete(items);
    setSelection(null);
  };

  /** `checked` is null outside of Select */
  const row = (task: DisplayTask, checked: boolean | null) => {
    const rowId = task.rootId ?? task.id;
    const active = activeId === task.id;
    const picking = checked !== null;
    return (
      <div
        key={rowId}
        className={`group flex h-9 items-center rounded-[9px] pr-2.5 text-[14px] text-row-text transition-colors duration-150 max-lg:-mx-2.5 max-lg:h-12 max-lg:rounded-[14px] max-lg:text-[16px] max-lg:text-text ${
          active ? "bg-side-on" : "hover:bg-side-hover"
        }`}
      >
        {picking && (
          <input
            type="checkbox"
            aria-label={`Select ${task.goal}`}
            className="ml-2.5 size-4 shrink-0 accent-[var(--btn)]"
            checked={checked}
            onChange={() => toggle(rowId)}
          />
        )}
        <button
          type="button"
          title={task.goal}
          aria-current={active ? "true" : undefined}
          onClick={() => (picking ? toggle(rowId) : onSelect(task))}
          className={`flex h-full min-w-0 flex-1 items-center gap-2 rounded-[9px] text-left outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-outline ${
            // under the words "Locked chats"
            task.locked ? "pl-[35px]" : "pl-2.5"
          }`}
        >
          {task.pinned && (
            <Pin size={14} strokeWidth={1.6} aria-label="Pinned" className="shrink-0 text-text-secondary" />
          )}
          <span className="min-w-0 flex-1 truncate leading-9 max-lg:leading-[48px]">{task.goal}</span>
        </button>
        {!picking && (
          <TaskMenu
            align="end"
            task={task}
            onPin={() => onPin(task)}
            onRename={() => onRename(task)}
            onDelete={() => onDelete([task])}
            onShare={() => onShare(task)}
            onLock={() => onLock(task)}
            triggerClassName={`ui-focus h-full shrink-0 items-center rounded pl-2 data-[open=true]:flex max-lg:!hidden ${
              active
                ? "flex"
                : "hidden group-focus-within:flex group-hover:flex pointer-coarse:flex"
            }`}
          >
            <Icon name="dots" size={16} />
          </TaskMenu>
        )}
      </div>
    );
  };

  const locked = lockedCount > 0 && !selecting && !loading && error === null && (
    <div className="ui-fade-in">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onLockedChats}
        className="flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[14px] text-row-text outline-offset-[-2px] transition-colors duration-150 hover:bg-side-hover focus-visible:outline-2 focus-visible:outline-outline max-lg:-mx-2.5 max-lg:h-12 max-lg:w-[calc(100%+20px)] max-lg:rounded-[14px] max-lg:text-[16px] max-lg:text-text"
      >
        <Icon name="lock" size={15} />
        <span className="min-w-0 flex-1 truncate">{CHAT_COPY.lockedChats}</span>
        <span className="text-text-secondary">{lockedCount}</span>
        <Icon
          name="chevronRight"
          size={14}
          className={`text-text-secondary transition-transform duration-150 ${expanded ? "rotate-90" : ""}`}
        />
      </button>
      {expanded && <div className="ui-fade-in">{lockedTasks.map((task) => row(task, null))}</div>}
    </div>
  );

  return (
    <section aria-label={CHAT_COPY.historyLabel} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between px-2.5 pb-2 pt-5 text-[13px] text-text-secondary max-lg:px-0 max-lg:pt-6 max-lg:text-[15px]">
        <h2>{CHAT_COPY.historyLabel}</h2>
        {ready && (
          <button
            type="button"
            className="ui-focus rounded transition-colors duration-150 hover:text-text"
            onClick={() => setSelection(selecting ? null : [])}
          >
            {selecting ? "Cancel" : "Select"}
          </button>
        )}
      </div>

      {selecting && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-2.5 pb-2 text-[13px] max-lg:px-0 max-lg:text-[15px]">
          <button
            type="button"
            className="ui-focus rounded hover:underline"
            onClick={() =>
              setSelection(
                selected.length === tasks.length ? [] : tasks.map((task) => task.rootId ?? task.id),
              )
            }
          >
            {selected.length === tasks.length ? "Clear" : "Select all"}
          </button>
          <button
            type="button"
            disabled={!selected.length}
            className="ui-focus rounded hover:underline disabled:opacity-45"
            onClick={() => remove(selected)}
          >
            Delete ({selected.length})
          </button>
          <button
            type="button"
            className="ui-focus rounded text-bad hover:underline"
            onClick={() => remove(tasks)}
          >
            Delete all
          </button>
        </div>
      )}

      <div className="chat-scrollbar m-side-list -mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pb-2 max-lg:pb-[104px]">
        {locked}
        {loading ? (
          <DelayedSkeleton>
            {SKELETON_WIDTHS.map((width, index) => (
              <div key={index} className="flex h-9 items-center px-2.5 max-lg:h-12 max-lg:px-0">
                <SkeletonBar className="h-[17px] max-lg:h-[18px]" style={{ width: `${width}%` }} />
              </div>
            ))}
          </DelayedSkeleton>
        ) : error ? (
          <div role="alert" className="px-2.5 py-2 text-[13px] text-text-secondary max-lg:px-0 max-lg:text-[15px]">
            <p className="leading-normal">{error}</p>
            <button type="button" onClick={onRetry} className="ui-focus mt-1.5 rounded text-text underline underline-offset-2">
              {CHAT_COPY.retry}
            </button>
          </div>
        ) : tasks.length === 0 && lockedCount > 0 ? null : tasks.length === 0 ? (
          <p className="px-2.5 py-2 text-[14px] text-text-secondary max-lg:px-0 max-lg:text-[16px]">{CHAT_COPY.noTasks}</p>
        ) : (
          <div className="ui-fade-in">
            {tasks.map((task) =>
              row(task, selecting ? (selection?.includes(task.rootId ?? task.id) ?? false) : null),
            )}
          </div>
        )}
      </div>
    </section>
  );
}
