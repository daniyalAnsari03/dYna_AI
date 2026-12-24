"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import PromptBubble from "@/components/chat/PromptBubble";
import StreamedText from "@/components/chat/StreamedText";
import { ThinkingMark } from "@/components/chat/Thinking";
import { useFollowReply } from "@/components/chat/useFollowReply";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { buys, leads, whenText, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { hasCash } from "@/lib/businessMoney";
import { takesOrders } from "@/lib/businessOrders";
import { hasExpiry } from "@/lib/businessPlaces";
import { hasStaff } from "@/lib/businessStaff";
import {
  loadChats,
  loadOlder,
  openChat,
  removeChat,
  sendAgain,
  sendMessage,
  useChat,
  useChatList,
  type Turn,
} from "@/lib/businessChats";
import { isPhoto, type ChatRow, type SentFile } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import BusinessCard from "./BusinessCard";
import BusinessInput, { addsOf } from "./BusinessInput";
import { DataView } from "./DataView";
import InputPage from "./InputPage";
import { BOX, ErrorLine, GHOST_BTN, MAIN_BTN, Row, TITLE } from "./parts";
import { WithBusiness } from "./WithBusiness";

const WIDTH = "max-w-[712px]";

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
    title: "Delete this chat?",
    body: `"${chat.title}" is taken off your list. What was saved from it stays saved.`,
    confirmLabel: "Delete",
    run: async () => {
      await removeChat(chat.id);
      done?.();
    },
  };
}

// ---------------------------------------------------------------- a new chat

export const NewChatPage = () => <WithBusiness>{(business) => <NewChat business={business} />}</WithBusiness>;

/** Questions that work today, for the role of this person. */
export function firstQuestions(business: MyBusiness): string[] {
  const buying = buys(business) ? ["Whom do we have to pay?"] : [];
  const cash = hasCash(business) ? ["How much cash is there?"] : [];
  const staff = hasStaff(business) ? ["Show me the attendance of this month"] : [];
  const dated = hasExpiry(business) ? ["What expires soon?"] : [];
  if (business.me.role === "accounts") return ["Show me the sales of today", "Which sales are not paid yet?", ...buying, ...cash, ...staff];
  const both = ["Which products are low in stock?", "Show me the sales of today", "Make a new sale", ...(takesOrders(business) ? ["Which orders have to go out?"] : []), ...dated];
  return leads(business) ? [...both, "What was my profit this month?", ...buying, ...cash, ...staff] : both;
}

function NewChat({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const start = useNewChat();
  return (
    <InputPage
      width={WIDTH}
      footer={<BusinessInput autoFocus placeholder="Ask about your business" adds={addsOf(business)} onSend={start} />}
    >
      <div>
        <h1 className={TITLE}>What do you need?</h1>
        <p className="mt-1.5 leading-[1.5] text-text-secondary">
          Write it in your own words. Nothing is saved before you press Allow.
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {firstQuestions(business).map((question) => (
          <button key={question} type="button" onClick={() => start(question)} className={CHIP}>
            {question}
          </button>
        ))}
      </div>
      {phone && <RecentChats />}
    </InputPage>
  );
}

export const CHIP =
  "ui-ghost !h-[32px] !rounded-[10px] !border-input-line !px-3 !py-0 !text-[13.5px] max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]";

/** On a phone the chats have no sidebar, so they are listed here. */
function RecentChats() {
  const list = useChatList();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => void loadChats(), []);
  if (list === null || list.rows.length === 0) return null;
  return (
    <section aria-labelledby="recent-chats" className="mt-2 flex flex-col gap-2.5">
      <h2 id="recent-chats" className="font-medium">
        Recent chats
      </h2>
      <div className={BOX}>
        {list.rows.map((chat) => (
          <div key={chat.id} className="flex items-center border-t border-row-line first:border-t-0">
            <Row href={`/business/chat/${chat.id}`} title={chat.title} sub={whenText(chat.updated_at)} />
            <button
              type="button"
              aria-label={`Delete ${chat.title}`}
              onClick={() => setConfirm(deleteState(chat))}
              className="ui-focus mr-1.5 grid size-11 shrink-0 place-items-center rounded-full text-text-secondary"
            >
              <Icon name="trash" size={18} />
            </button>
          </div>
        ))}
      </div>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}

/** The chats in the sidebar of a computer. */
export function SidebarChats({ openId, onDelete }: { openId: string | null; onDelete: (chat: ChatRow) => void }) {
  const router = useRouter();
  const list = useChatList();
  useEffect(() => void loadChats(), []);
  if (list === null || list.rows.length === 0) return null;
  return (
    <section aria-labelledby="recent-chats" className="flex flex-col gap-0.5">
      <h2 id="recent-chats" className="px-2.5 pb-1 pt-4 text-[13px] text-text-secondary">
        Recent chats
      </h2>
      {list.rows.map((chat) => (
        <div key={chat.id} className={`ui-it group !gap-1 !pr-1 ${chat.id === openId ? "is-on" : "text-text-secondary"}`}>
          <button
            type="button"
            title={chat.title}
            aria-current={chat.id === openId ? "page" : undefined}
            onClick={() => router.push(`/business/chat/${chat.id}`)}
            className="ui-focus h-full min-w-0 flex-1 truncate rounded text-left"
          >
            {chat.title}
          </button>
          <PopMenu
            label={`Actions for ${chat.title}`}
            width={150}
            triggerClassName="ui-focus grid size-7 shrink-0 place-items-center rounded-md opacity-0 hover:text-text focus-visible:opacity-100 group-hover:opacity-100 data-[open=true]:opacity-100"
            items={[{ label: "Delete", icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => onDelete(chat) }]}
          >
            <Icon name="dots" size={16} strokeWidth={2} />
          </PopMenu>
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------- one chat

export function ChatPage() {
  const { id } = useParams<{ id: string }>();
  return <WithBusiness>{(business) => <Chat key={id} id={id} business={business} />}</WithBusiness>;
}

type Group = { question: Turn | null; answers: Turn[] };

/** A question with its answer; the page scrolls by these. */
export function groupsOf(turns: readonly Turn[]): Group[] {
  const groups: Group[] = [];
  for (const turn of turns) {
    if (turn.role === "user") groups.push({ question: turn, answers: [] });
    else if (groups.length === 0) groups.push({ question: null, answers: [turn] });
    else groups.at(-1)!.answers.push(turn);
  }
  return groups;
}

function Chat({ id, business }: { id: string; business: MyBusiness }) {
  const router = useRouter();
  const chat = useChat(id);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState<"loading" | string | null>(null);
  useFollowReply(scrollRef, contentRef, chat.live);
  useEffect(() => void openChat(id), [id]);

  const loadMore = async () => {
    const box = scrollRef.current;
    const before = box === null ? 0 : box.scrollHeight - box.scrollTop;
    setOlder("loading");
    try {
      await loadOlder(id);
      setOlder(null);
      // the line that was being read stays where it was
      requestAnimationFrame(() => {
        if (box !== null) box.scrollTop = box.scrollHeight - before;
      });
    } catch (reason) {
      setOlder(businessErrorMessage(reason));
    }
  };

  if (chat.status === "missing" || chat.status === "error") {
    return (
      <div className="m-auto flex max-w-[380px] flex-col items-center gap-4 px-6 text-center max-lg:absolute max-lg:inset-0 max-lg:m-0 max-lg:max-w-none max-lg:justify-center">
        <p role="alert" className="leading-[1.5] text-text-secondary">
          {chat.status === "missing" ? "This chat was deleted or does not belong to you." : chat.problem}
        </p>
        <button
          type="button"
          className={MAIN_BTN}
          onClick={() => (chat.status === "missing" ? router.replace("/business/chat") : void openChat(id))}
        >
          {chat.status === "missing" ? "New chat" : "Try again"}
        </button>
      </div>
    );
  }
  const groups = groupsOf(chat.turns);
  return (
    <InputPage
      width={WIDTH}
      scrollRef={scrollRef}
      contentRef={contentRef}
      footer={
        <BusinessInput
          autoFocus
          placeholder="Reply"
          adds={addsOf(business)}
          busy={chat.busy || chat.status === "loading"}
          onSend={(text, files) => sendMessage(id, text, files)}
        />
      }
    >
      <h1 className="sr-only">{chat.title || "Chat"}</h1>
      {chat.status === "loading" ? (
        <ChatLines />
      ) : (
        <>
          {chat.more && (
            <div className="flex flex-col items-center gap-2">
              <button type="button" disabled={older === "loading"} onClick={() => void loadMore()} className={GHOST_BTN}>
                {older === "loading" ? "Loading…" : "Show older messages"}
              </button>
              {older !== "loading" && <ErrorLine>{older}</ErrorLine>}
            </div>
          )}
          {groups.map((group, index) => {
            const live = group.question !== null && group.question.key === chat.live;
            return (
              <section
                key={group.question?.key ?? "first"}
                data-live-turn={live ? "" : undefined}
                // room under a new question, so it can glide to the top of the page
                className={`flex min-w-0 flex-col gap-[18px] max-lg:gap-4 ${index > 0 ? "mt-3" : ""} ${live ? "min-h-[calc(100cqh-60px)]" : ""}`}
              >
                {group.question !== null && <Question turn={group.question} />}
                {group.answers.map((turn) => (
                  <Answer key={turn.key} chatId={id} turn={turn} />
                ))}
                <span data-turn-end="" aria-hidden="true" className="-mt-[18px] block h-0" />
              </section>
            );
          })}
        </>
      )}
    </InputPage>
  );
}

function Question({ turn }: { turn: Turn }) {
  return (
    <div className={`flex flex-col items-end gap-2 ${turn.fresh ? "ui-rise-in" : ""}`}>
      {turn.files.map((file) => (
        <span key={file.id} className="ui-chip max-w-[85%] !bg-bubble">
          <Icon name={isPhoto(file.name) ? "image" : "file"} size={15} />
          <span className="min-w-0 truncate">{file.name}</span>
        </span>
      ))}
      {turn.text !== "" && <PromptBubble goal={turn.text} />}
    </div>
  );
}

function Answer({ chatId, turn }: { chatId: string; turn: Turn }) {
  const waiting = turn.status === "running" && turn.text === "";
  return (
    <>
      {turn.unsent !== null ? (
        <div className="flex flex-wrap items-center gap-3">
          <ErrorLine>{turn.unsent}</ErrorLine>
          <button type="button" onClick={() => sendAgain(chatId, turn.key)} className={`${GHOST_BTN} max-lg:!h-[38px]`}>
            Send again
          </button>
        </div>
      ) : waiting ? (
        <p role="status" className="flex min-h-[25px] items-center gap-[9px] text-[15px] text-step max-lg:text-[16px]">
          <ThinkingMark />
          <span key={turn.step ?? ""} className="ui-fade-in min-w-0 truncate">
            {turn.step ?? "Thinking"}
          </span>
        </p>
      ) : (
        turn.text !== "" && <StreamedText content={turn.text} animate={turn.fresh} />
      )}
      {turn.views.map((view, index) => (
        <DataView key={index} view={view} />
      ))}
      {turn.cards.map((card) => (
        <BusinessCard key={card.id} chatId={chatId} shown={card} />
      ))}
    </>
  );
}

function ChatLines() {
  return (
    <div role="status" aria-label="Loading">
      <DelayedSkeleton>
        <div className="flex flex-col gap-[18px]">
          <Skeleton className="h-[44px] w-[240px] self-end !rounded-[16px]" />
          <Skeleton className="h-4 w-[70%]" />
          <Skeleton className="h-[150px] w-full !rounded-[14px]" />
        </div>
      </DelayedSkeleton>
    </div>
  );
}
