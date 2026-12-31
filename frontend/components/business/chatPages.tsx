"use client";

import { said, t } from "@/lib/businessWords";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import PromptBubble from "@/components/chat/PromptBubble";
import StreamedText from "@/components/chat/StreamedText";
import { useFollowReply } from "@/components/chat/useFollowReply";
import { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { buys, leads, type MyBusiness } from "@/lib/business";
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
import { businessName } from "@/lib/greeting";
import { isPhoto, type ChatRow, type SentFile } from "@/lib/businessWork";
import BusinessCard from "./BusinessCard";
import BusinessInput, { addsOf } from "./BusinessInput";
import { DataView } from "./DataView";
import SentPhoto from "./SentPhoto";
import BusinessGreeting from "./BusinessGreeting";
import InputPage, { leaveMiddle, NewChatFrame } from "./InputPage";
import { ErrorLine, GHOST_BTN, MAIN_BTN } from "./parts";
import { ThinkingPetals } from "./PetalMark";
import { WithBusiness } from "./WithBusiness";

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

// ---------------------------------------------------------------- a new chat

export const NewChatPage = () => <WithBusiness>{(business) => <NewChat business={business} />}</WithBusiness>;

/** Questions that work today, for the role of this person. */
export function firstQuestions(business: MyBusiness): string[] {
  const buying = buys(business) ? [t("Whom do we have to pay?")] : [];
  const cash = hasCash(business) ? [t("How much cash is there?")] : [];
  const staff = hasStaff(business) ? [t("Show me the attendance of this month")] : [];
  const dated = hasExpiry(business) ? [t("What expires soon?")] : [];
  if (business.me.role === "accounts") return [t("Show me the sales of today"), t("Who has not paid yet?"), ...buying, ...cash, ...staff];
  const both = [t("Which products are almost finished?"), t("Show me the sales of today"), t("Make a new sale"), ...(takesOrders(business) ? [t("Which orders have to go out?")] : []), ...dated];
  return leads(business) ? [...both, t("How much profit this month?"), ...buying, ...cash, ...staff] : both;
}

function NewChat({ business }: { business: MyBusiness }) {
  const open = useNewChat();
  const start = (text: string, files?: SentFile[]) => {
    leaveMiddle();
    open(text, files);
  };
  return (
    <NewChatFrame
      greeting={<BusinessGreeting name={businessName(business)} />}
      input={<BusinessInput autoFocus placeholder={t("Ask about your shop")} adds={addsOf(business)} onSend={start} />}
    >
      <div className="flex flex-wrap justify-center gap-2.5">
        {firstQuestions(business).map((question) => (
          <button key={question} type="button" onClick={() => start(question)} className={CHIP}>
            {question}
          </button>
        ))}
      </div>
      <p className="text-balance text-center leading-[1.5] text-text-secondary">
        {t("Write in your own words. Nothing is saved until you press Allow.")}
      </p>
    </NewChatFrame>
  );
}

export const CHIP =
  "ui-ghost !h-[32px] !rounded-[10px] !border-input-line !px-3 !py-0 !text-[13.5px] max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]";

/** The chats in the sidebar of a computer. */
export function SidebarChats({ openId, onDelete }: { openId: string | null; onDelete: (chat: ChatRow) => void }) {
  const router = useRouter();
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
          {chat.status === "missing" ? t("This chat is not here.") : chat.problem}
        </p>
        <button
          type="button"
          className={MAIN_BTN}
          onClick={() => (chat.status === "missing" ? router.replace("/business/chat") : void openChat(id))}
        >
          {chat.status === "missing" ? t("New chat") : t("Try again")}
        </button>
      </div>
    );
  }
  const groups = groupsOf(chat.turns);
  return (
    <InputPage
      scrollRef={scrollRef}
      contentRef={contentRef}
      footer={
        <BusinessInput
          autoFocus
          mode="chat"
          placeholder={t("Reply")}
          adds={addsOf(business)}
          busy={chat.busy || chat.status === "loading"}
          onSend={(text, files) => sendMessage(id, text, files)}
        />
      }
    >
      <h1 className="sr-only">{chat.title || t("Chat")}</h1>
      {chat.status === "loading" ? (
        <ChatLines />
      ) : (
        <>
          {chat.more && (
            <div className="flex flex-col items-center gap-2">
              <button type="button" disabled={older === "loading"} onClick={() => void loadMore()} className={GHOST_BTN}>
                {older === "loading" ? t("Loading…") : t("Show older messages")}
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
      {turn.files.map((file) => isPhoto(file.name) ? <SentPhoto key={file.id} file={file} /> : (
        <span key={file.id} className="ui-chip max-w-[85%] !bg-bubble">
          <Icon name="file" size={15} />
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
            {t("Send again")}
          </button>
        </div>
      ) : waiting ? (
        <p role="status" className="flex min-h-[25px] items-center gap-[9px] text-[15px] text-step max-lg:text-[16px]">
          <ThinkingPetals />
          <span key={turn.step ?? ""} className="ui-fade-in min-w-0 truncate">
            {turn.step === null ? t("Thinking") : said(turn.step)}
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
    <div role="status" aria-label={t("Loading")}>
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
