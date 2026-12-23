"use client";

import Icon from "@/components/ui/icons";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import type { DisplayTask } from "@/lib/taskPreferences";
import { useSidebarVisibility } from "@/lib/sidebarVisibility";
import TaskMenu from "./TaskMenu";

type ChatHeaderProps = {
  title: string;
  task: DisplayTask | null;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onShare: () => void;
  onLock: () => void;
};

export default function ChatHeader({
  title,
  task,
  onPin,
  onRename,
  onDelete,
  onShare,
  onLock,
}: ChatHeaderProps) {
  const sidebarVisible = useSidebarVisibility();
  return (
    <header
      className={`hidden h-14 shrink-0 items-center pr-6 text-[14px] lg:flex ${
        sidebarVisible ? "pl-6" : "pl-[52px]"
      }`}
    >
      {task ? (
        <TaskMenu
          task={task}
          onPin={onPin}
          onRename={onRename}
          onDelete={onDelete}
          onShare={onShare}
          onLock={onLock}
          triggerClassName="ui-focus flex min-w-0 items-center gap-3 rounded-md text-left"
        >
          <span className="truncate">{title}</span>
          <Icon name="chevronDown" size={15} className="text-text-secondary" />
        </TaskMenu>
      ) : title === "" ? (
        <DelayedSkeleton>
          <Skeleton className="h-3.5 w-[169px]" />
        </DelayedSkeleton>
      ) : (
        <span className="truncate">{title}</span>
      )}
    </header>
  );
}
