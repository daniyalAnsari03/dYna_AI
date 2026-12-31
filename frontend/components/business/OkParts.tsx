"use client";

import { said, t } from "@/lib/businessWords";
import { useEffect, useRef, useState } from "react";
import { clock, readAsk, type NeedsOk } from "@/lib/businessWatch";
import type { ShownCard } from "@/lib/businessWork";
import Icon from "@/components/ui/icons";
import { Pill } from "./parts";

/** The OK of the owner or a manager, for a price above the limit of the seller. */

const EVERY_MS = 4000;

/** Reads the question again while it waits, and when a yes runs out. */
export function useAnswer(card: ShownCard | null, onCard: (card: ShownCard) => void): void {
  const ok = card?.ok;
  const id = card?.state === "open" && (ok?.state === "waiting" || ok?.state === "allowed") ? ok.id : null;
  // a yes does not change any more; only its end matters
  const every = ok?.state === "waiting" ? EVERY_MS : Math.max(1, ok?.left ?? 0) * 1000 + 500;
  const latest = useRef(onCard);
  useEffect(() => {
    latest.current = onCard;
  });
  useEffect(() => {
    if (id === null) return;
    let open = true;
    const look = async () => {
      if (document.hidden) return;
      try {
        const found = await readAsk(id);
        if (open && found.mine) latest.current(found.card);
      } catch {
        // the next look tries again
      }
    };
    const timer = setInterval(() => void look(), every);
    const back = () => void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      open = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [id, every]);
}

/** Counts down from what the server said; the clock of the phone does not matter. */
export function TimeLeft({ seconds }: { seconds: number }) {
  const [first] = useState(seconds);
  const [gone, setGone] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setGone(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span role="timer" className="shrink-0 tabular-nums">{clock(first - gone)}</span>;
}

export function OkLine({ ok }: { ok: NeedsOk }) {
  const counting = ok.state === "waiting" || ok.state === "allowed";
  return (
    <div role="status" className="flex items-start gap-2.5 text-[13px] leading-[1.45] max-lg:text-[14px]">
      {ok.state === "allowed" ? <Icon name="check" size={17} strokeWidth={2} /> : ok.state === "waiting" ? <Icon name="clock" size={17} /> : <Pill tone="bad">{t("Needs OK")}</Pill>}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{said(ok.say)}</span>
      {counting && <TimeLeft key={`${ok.state}-${ok.until}`} seconds={ok.left} />}
    </div>
  );
}
