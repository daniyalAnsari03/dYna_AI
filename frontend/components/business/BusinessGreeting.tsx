"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import DynaWords from "@/components/ui/DynaWords";
import { useChatLine, withName } from "@/lib/greeting";
import { styleTurn } from "@/lib/petals";
import { useIsPhone } from "@/lib/useIsPhone";
import PetalMark from "./PetalMark";

const next = styleTurn("dyna-petals-greeting");
let motion = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const turn = () => {
  motion = next();
  for (const listener of listeners) listener();
};

/** The petals and the line over a new Business chat. Always English, as in the normal chat. */
export default function BusinessGreeting({ name }: { name: string }) {
  const line = useChatLine();
  const phone = useIsPhone();
  const now = useSyncExternalStore(subscribe, () => motion, () => 0);
  // the petals move in another way with every new line, and each time the page is opened
  useLayoutEffect(turn, [line]);
  return (
    <div className="flex items-center justify-center gap-3 max-lg:gap-2">
      <PetalMark size={phone ? 48 : 58} motion={now} />
      <h1 className="min-w-0 text-balance font-serif-thin [overflow-wrap:anywhere] text-[40px] leading-[1.15] max-lg:text-[32px]">
        <span key={line} className="ui-fade-in inline-block">
          <DynaWords>{line === null ? " " : withName(line, name)}</DynaWords>
        </span>
      </h1>
    </div>
  );
}
