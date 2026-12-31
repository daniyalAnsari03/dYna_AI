"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import { useReady } from "@/components/ui/PageLink";
import PopMenu from "@/components/ui/PopMenu";
import { loadChats, removeChat, sendMessage, useChatList } from "@/lib/businessChats";
import type { ChatRow, SentFile } from "@/lib/businessWork";
import { t } from "@/lib/businessWords";

/** What every page needs of the chats; how an answer is drawn is loaded with a chat only. */

/** Asks in a new chat and opens it. */
export function useNewChat() {
  const router = useRouter();
  return (text: string, files: SentFile[] = []) => {
    const id = crypto.randomUUID();
    sendMessage(id, text, files);
    router.push(`/business/chat/${id}`);
  };
}

export function deleteState(chat: ChatRow, done?: () => void): ConfirmState {
  return {
    title: t("Delete this chat?"),
    body: t`"${chat.title}" is removed from your list. Saved work stays saved.`,
    confirmLabel: t("Delete"),
    run: async () => {
      await removeChat(chat.id);
      done?.();
    },
  };
}

export const CHIP =
  "ui-ghost !h-[32px] !rounded-[10px] !border-input-line !px-3 !py-0 !text-[13.5px] max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]";

/** The chats in the sidebar of a computer. */
export function SidebarChats({ openId, onDelete }: { openId: string | null; onDelete: (chat: ChatRow) => void }) {
  const router = useRouter();
  const ready = useReady();
  const list = useChatList();
  useEffect(() => void loadChats(), []);
  if (list === null || list.rows.length === 0) return null;
  return (
    <section aria-labelledby="recent-chats" className="flex flex-col gap-0.5">
      <h2 id="recent-chats" className="px-2.5 pb-1 pt-4 text-[13px] text-text-secondary">
        {t("Recent chats")}
      </h2>
      {list.rows.map((chat) => (
        <div key={chat.id} className={`ui-it group !gap-1 !pr-1 ${chat.id === openId ? "is-on" : "text-text-secondary"}`}>
          <button
            type="button"
            title={chat.title}
            aria-current={chat.id === openId ? "page" : undefined}
            {...ready(`/business/chat/${chat.id}`)}
            onClick={() => router.push(`/business/chat/${chat.id}`)}
            className="ui-focus h-full min-w-0 flex-1 truncate rounded text-left"
          >
            {chat.title}
          </button>
          <PopMenu
            label={t`Actions for ${chat.title}`}
            width={150}
            triggerClassName="ui-focus grid size-7 shrink-0 place-items-center rounded-md opacity-0 hover:text-text focus-visible:opacity-100 group-hover:opacity-100 data-[open=true]:opacity-100"
            items={[{ label: t("Delete"), icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => onDelete(chat) }]}
          >
            <Icon name="dots" size={16} strokeWidth={2} />
          </PopMenu>
        </div>
      ))}
    </section>
  );
}
