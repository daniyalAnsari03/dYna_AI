"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { CHAT_SIZE } from "@/components/chat/chatSize";
import { EASE_OUT } from "@/components/ui/Modal";
import { useIsPhone } from "@/lib/useIsPhone";

/** A page with the input at its bottom: the overview and the chats, all as wide as an open chat of the normal dYna. */
export default function InputPage({
  scrollRef,
  contentRef,
  footer,
  children,
}: {
  scrollRef?: RefObject<HTMLDivElement | null>;
  contentRef?: RefObject<HTMLDivElement | null>;
  footer: ReactNode;
  children: ReactNode;
}) {
  const phone = useIsPhone();
  const input = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => glide(input.current), []);
  return (
    <div className={phone ? "absolute inset-0" : "flex min-h-0 flex-1 flex-col"}>
      <div
        ref={scrollRef}
        tabIndex={-1}
        className={`chat-scrollbar overflow-y-auto overflow-x-hidden overscroll-contain outline-none [container-type:size] max-lg:h-full max-lg:pb-[164px] max-lg:pt-[22px] lg:min-h-0 lg:flex-1 lg:pb-7 lg:pt-[30px] lg:[scrollbar-gutter:stable_both-edges] ${CHAT_SIZE.side}`}
        // the last lines end softly above the input, on a phone above the icon row
        style={{ maskImage: phone ? "linear-gradient(to top, transparent 76px, #000 104px)" : "linear-gradient(to top, transparent, #000 28px)" }}
      >
        <div ref={contentRef} data-enter="" className={`mx-auto flex w-full flex-col gap-[18px] max-lg:gap-3.5 ${CHAT_SIZE.text}`}>
          {children}
        </div>
      </div>
      <div className={`m-input-place max-lg:absolute max-lg:inset-x-4 max-lg:bottom-20 max-lg:z-[5] lg:shrink-0 lg:pb-5 lg:pt-1 ${CHAT_SIZE.inputSide}`}>
        <div ref={input} className={`mx-auto w-full ${CHAT_SIZE.input}`}>{footer}</div>
      </div>
    </div>
  );
}

/** the input in the middle of a new chat, while it is there */
let middle: HTMLElement | null = null;
/** where it stood, and when it was left */
let left: { top: number; at: number } | null = null;

/** Called when a new chat is sent, so its input can glide on from here. */
export function leaveMiddle(): void {
  left = middle === null ? null : { top: middle.getBoundingClientRect().top, at: Date.now() };
}

/** The input of a new chat glides down to its place in the open chat, as in the normal chat. */
function glide(input: HTMLElement | null): void {
  const from = left;
  left = null;
  if (input === null || from === null || Date.now() - from.at > 1500 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const way = from.top - input.getBoundingClientRect().top;
  const gliding = input.animate([{ transform: `translateY(${way}px)` }, { transform: "none" }], { duration: 500, easing: `cubic-bezier(${EASE_OUT.join(",")})` });
  // it starts when the new page is on the screen; before that a part of the way would be skipped
  gliding.pause();
  requestAnimationFrame(() => requestAnimationFrame(() => gliding.play()));
}

/** A new chat: on a computer the input stands in the middle under the greeting, on a phone at its place at the bottom. */
export function NewChatFrame({ greeting, input, children }: { greeting: ReactNode; input: ReactNode; children: ReactNode }) {
  const phone = useIsPhone();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    middle = box.current;
    return () => {
      middle = null;
    };
  }, [phone]);
  if (phone) {
    return (
      <InputPage footer={input}>
        <div className="flex min-h-[100cqh] flex-col justify-center gap-6">
          {greeting}
          {children}
        </div>
      </InputPage>
    );
  }
  return (
    <div className={`chat-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden [container-type:size] [scrollbar-gutter:stable_both-edges] ${CHAT_SIZE.inputSide}`}>
      <div className={`mx-auto flex w-full flex-col pb-7 pt-[max(24px,calc((100cqh-308px)*0.4475))] ${CHAT_SIZE.input}`}>
        {greeting}
        <div ref={box} className="relative z-10 mt-8">{input}</div>
        <div className="mt-[19px] flex flex-col gap-5">{children}</div>
      </div>
    </div>
  );
}
