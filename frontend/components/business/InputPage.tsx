"use client";

import type { ReactNode, RefObject } from "react";
import { CHAT_SIZE } from "@/components/chat/chatSize";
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
        <div className={`mx-auto w-full ${CHAT_SIZE.input}`}>{footer}</div>
      </div>
    </div>
  );
}
