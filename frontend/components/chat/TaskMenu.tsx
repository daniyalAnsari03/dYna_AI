"use client";

import { Pin, PinOff } from "lucide-react";
import type { ReactNode } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import type { DisplayTask } from "@/lib/taskPreferences";
import { CHAT_COPY } from "./constants";

type TaskMenuProps = {
  children: ReactNode;
  triggerClassName: string;
  label?: string;
  task: DisplayTask;
  align?: "start" | "end";
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onShare: () => void;
  onLock: () => void;
};

/** The chat's own address; only its owner can open it. */
export function chatLink(task: DisplayTask): string {
  return `${window.location.origin}/new?run=${encodeURIComponent(task.id)}`;
}

/** The one menu of a chat: header, three dots of the sidebar, and phone. */
export default function TaskMenu({
  children,
  triggerClassName,
  label = CHAT_COPY.taskActions,
  task,
  align = "start",
  onPin,
  onRename,
  onDelete,
  onShare,
  onLock,
}: TaskMenuProps) {
  const PinIcon = task.pinned ? PinOff : Pin;
  return (
    <PopMenu
      label={label}
      align={align}
      width={190}
      triggerClassName={triggerClassName}
      items={[
        {
          label: task.pinned ? CHAT_COPY.unpin : CHAT_COPY.pin,
          icon: <PinIcon size={16} strokeWidth={1.6} aria-hidden="true" />,
          onSelect: onPin,
        },
        { label: CHAT_COPY.rename, icon: <Icon name="pencil" size={16} />, onSelect: onRename },
        {
          label: CHAT_COPY.share,
          icon: <Icon name="share" size={16} />,
          onSelect: onShare,
          disabled: task.locked === true,
        },
        {
          label: CHAT_COPY.copyLink,
          icon: <Icon name="copy" size={16} />,
          onSelect: () => navigator.clipboard.writeText(chatLink(task)),
          done: CHAT_COPY.copied,
        },
        {
          label: task.locked ? CHAT_COPY.unlock : CHAT_COPY.lock,
          icon: <Icon name="lock" size={16} />,
          onSelect: onLock,
          separated: true,
        },
        {
          label: CHAT_COPY.delete,
          icon: <Icon name="trash" size={16} />,
          onSelect: onDelete,
          separated: true,
          danger: true,
        },
      ]}
    >
      {children}
    </PopMenu>
  );
}
