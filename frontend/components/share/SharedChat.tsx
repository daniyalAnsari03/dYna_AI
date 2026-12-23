"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import ChatSkeleton from "@/components/chat/ChatSkeleton";
import DataCards from "@/components/chat/DataCards";
import MarkdownAnswer from "@/components/chat/MarkdownAnswer";
import PromptBubble from "@/components/chat/PromptBubble";
import SidePanel from "@/components/panel/SidePanel";
import Icon from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import ThemeSwitch from "@/components/ui/ThemeSwitch";
import { getSharedChat, sharedToolCalls, type SharedChat as Chat, type SharedTurn } from "@/lib/sharedChat";

function Turn({ turn, index }: { turn: SharedTurn; index: number }) {
  const calls = useMemo(() => sharedToolCalls(turn, index), [turn, index]);
  return (
    <section className="flex min-w-0 flex-col gap-3 max-lg:gap-[15px]">
      <div className="mb-2 max-lg:mb-0">
        <PromptBubble goal={turn.question} />
      </div>
      <DataCards toolCalls={calls} source="Database" />
      {turn.answer && <MarkdownAnswer content={turn.answer} />}
      {turn.files.length > 0 && (
        <ul aria-label="Files" className="flex flex-col gap-3">
          {turn.files.map((name) => (
            <li
              key={name}
              className="flex min-h-16 max-w-md items-center gap-3 rounded-[14px] border border-card-line bg-card px-3.5 py-3"
            >
              <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-card-icon-bg text-card-icon">
                <Icon name="file" size={17} />
              </span>
              <span className="line-clamp-2 min-w-0 flex-1 text-[14px] font-semibold [overflow-wrap:anywhere]">
                {name}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A chat somebody shared: read only, without a login (/share/<token>). */
export default function SharedChat() {
  const { token } = useParams<{ token: string }>();
  const [chat, setChat] = useState<Chat | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getSharedChat(token, controller.signal)
      .then(setChat)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [token, attempt]);

  return (
    <div className="ui chat-page relative flex h-dvh w-full overflow-hidden text-[15px] text-text max-lg:text-[16px]">
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between px-6 max-lg:px-5">
          <Link href="/" className="ui-focus flex rounded">
            <LogoText size={26} />
          </Link>
          <span className="site !min-h-0 !bg-none !bg-transparent">
            <ThemeSwitch />
          </span>
        </header>
        <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-16 pt-2 [container-type:size] max-lg:px-5 lg:px-10 lg:[scrollbar-gutter:stable_both-edges]">
          <div className="mx-auto w-full max-w-[900px] lg:px-[22px]">
            {failed ? (
              <div role="alert" className="pt-[30vh] text-center text-text-secondary">
                <p>Could not load this chat.</p>
                <button
                  type="button"
                  onClick={() => {
                    setFailed(false);
                    setAttempt((current) => current + 1);
                  }}
                  className="ui-ghost mt-4"
                >
                  Try again
                </button>
              </div>
            ) : chat === undefined ? (
              <ChatSkeleton />
            ) : chat === null ? (
              <p className="pt-[30vh] text-center text-text-secondary">This link does not work anymore.</p>
            ) : (
              <article className="ui-fade-in">
                <h1 className="mb-7 mt-2 text-[20px] font-semibold leading-snug [overflow-wrap:anywhere]">
                  {chat.title}
                </h1>
                {chat.turns.map((turn, index) => (
                  <div key={index} className={index > 0 ? "mt-12 max-lg:mt-[45px]" : undefined}>
                    <Turn turn={turn} index={index} />
                  </div>
                ))}
              </article>
            )}
          </div>
        </div>
      </main>
      <SidePanel />
    </div>
  );
}
