"use client";

import type { ReactNode, RefObject } from "react";
import { useIsPhone } from "@/lib/useIsPhone";

/** A page with the input at its bottom: the overview and the chats. */
export default function InputPage({
  width,
  scrollRef,
  contentRef,
  footer,
  children,
}: {
  /** Tailwind class of the column, as wide as in the approved pictures */
  width: string;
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
        className="chat-scrollbar overflow-y-auto overflow-x-hidden overscroll-contain outline-none [container-type:size] max-lg:h-full max-lg:px-[18px] max-lg:pb-[164px] max-lg:pt-[22px] lg:min-h-0 lg:flex-1 lg:px-6 lg:pb-7 lg:pt-[30px] lg:[scrollbar-gutter:stable_both-edges]"
        // the last lines end softly above the input, on a phone above the icon row
        style={{ maskImage: phone ? "linear-gradient(to top, transparent 76px, #000 104px)" : "linear-gradient(to top, transparent, #000 28px)" }}
      >
        <div ref={contentRef} className={`mx-auto flex w-full flex-col gap-[18px] max-lg:gap-3.5 ${width}`}>
          {children}
        </div>
      </div>
      <div className="max-lg:absolute max-lg:inset-x-4 max-lg:bottom-20 max-lg:z-[5] lg:shrink-0 lg:px-6 lg:pb-[30px] lg:pt-1">
        <div className={`mx-auto w-full ${width}`}>{footer}</div>
      </div>
    </div>
  );
}
