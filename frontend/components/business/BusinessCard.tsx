"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { STEP_MOTION } from "@/components/chat/constants";
import Icon from "@/components/ui/icons";
import { askInChat, decide, isRenewed, putCard } from "@/lib/businessChats";
import { canAsk, mustWait } from "@/lib/businessWatch";
import type { CardState, ShownCard } from "@/lib/businessWork";
import { CardContent, shortOf, ShortLine } from "./CardContent";
import { OkLine, useAnswer } from "./OkParts";
import { ErrorLine, GHOST_BTN, MAIN_BTN, Pill } from "./parts";

const CLOSED: Record<Exclude<CardState, "open" | "saved">, string> = {
  denied: "Not saved",
  replaced: "Not saved. There is a newer card.",
  expired: "Not saved. This card is more than 1 day old.",
};

/** "Saved. The goods came back." has a green Saved beside it, so the word is not written twice. */
const done = (text: string | null) => (text ?? "").replace(/^Saved\.\s*/, "") || "Saved";
const MARK = "grid size-9 shrink-0 place-items-center rounded-full";
const HEAD = "flex min-h-[46px] items-center gap-3 px-[17px] max-lg:px-4";

const SMALL = "max-lg:!h-[38px] max-lg:flex-1 max-lg:!rounded-[19px] max-lg:!text-[15px]";

/** A card of the chat. Nothing is saved before Allow; afterwards it folds to one line. */
export default function BusinessCard({ chatId, shown }: { chatId: string; shown: ShownCard }) {
  const reducedMotion = useReducedMotion();
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const { card, state, ok } = shown;
  const open = state === "open";
  const short = state === "saved" && !unfolded ? shortOf(card) : null;

  useAnswer(shown, (next) => putCard(chatId, next));

  const press = async (allow: boolean) => {
    setBusy(allow ? "allow" : "deny");
    setError(null);
    setError(await (allow && canAsk(ok) ? askInChat(chatId, shown) : decide(chatId, shown, allow)));
    setBusy(null);
  };

  return (
    <div
      role="group"
      aria-label={card.name === null ? card.title : `${card.title} ${card.name}`}
      aria-busy={busy !== null}
      className="ui-step-in min-w-0 overflow-hidden rounded-[14px] border border-card-line bg-card"
    >
      {!open && (
        <button
          type="button"
          aria-expanded={unfolded}
          onClick={() => setUnfolded((now) => !now)}
          className={`${HEAD} w-full text-left outline-none focus-visible:bg-card-strip ${state === "saved" ? "py-3" : "py-2.5"}`}
        >
          {state === "saved" ? (
            <span aria-hidden="true" className={`${MARK} bg-ok-bg text-ok`}>
              <Icon name="check" size={19} strokeWidth={2} />
            </span>
          ) : (
            <Icon name="close" size={17} strokeWidth={2} className="text-text-secondary" />
          )}
          <span className="min-w-0 flex-1">
            <span role="status" className={`block leading-[1.4] [overflow-wrap:anywhere] ${state === "saved" ? "font-semibold" : "text-text-secondary"}`}>
              {state === "saved" && <span className="sr-only">Saved. </span>}
              {state === "saved" ? done(shown.saved) : `${ok?.state === "refused" ? `Not saved. ${ok.say}` : CLOSED[state]}${card.name === null ? "" : `: ${card.name}`}`}
            </span>
            {short !== null && <ShortLine colours={short.colours} text={short.text} />}
            {short !== null && short.figure !== null && <span className="mt-1 block text-[16px] font-semibold leading-[1.3] tabular-nums lg:hidden">{short.figure}</span>}
          </span>
          {state === "saved" && (
            <span className="flex shrink-0 flex-col items-end gap-1">
              {short !== null && short.figure !== null && <span className="text-[16px] font-semibold leading-[1.3] tabular-nums max-lg:hidden">{short.figure}</span>}
              <span aria-hidden="true" className={`rounded-full bg-ok-bg px-[11px] py-0.5 text-[12px] font-medium text-ok max-[359px]:hidden`}>
                Saved
              </span>
            </span>
          )}
          <Icon name="chevronDown" size={16} className={`text-text-secondary transition-transform duration-200 ${unfolded ? "rotate-180" : ""}`} />
        </button>
      )}
      <motion.div
        initial={false}
        animate={open || unfolded ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : STEP_MOTION.approval, ease: STEP_MOTION.ease }}
        inert={!open && !unfolded}
        className="overflow-hidden"
      >
        {open && (
          <div className={`${HEAD} py-3`}>
            <span aria-hidden="true" className={`${MARK} bg-card-icon-bg text-card-icon`}>
              <Icon name="shieldPlain" size={18} />
            </span>
            <div className="min-w-0 flex-1 leading-[1.35]">
              <h3 className="font-semibold max-lg:text-[16px]">{card.title}</h3>
              {card.name !== null && <p className="text-[13px] text-text-secondary [overflow-wrap:anywhere]">{card.name}</p>}
            </div>
            {isRenewed(shown.id) && <Pill>New numbers</Pill>}
          </div>
        )}
        <CardContent card={card} named={!open && !(shown.saved ?? "").includes(card.name ?? "")} />
        {open && (
          <div className="flex flex-col gap-2.5 px-[17px] pb-[17px] pt-3.5 max-lg:px-4 max-lg:pb-3.5">
            {isRenewed(shown.id) && (
              <p className="text-[13px] leading-[1.45] text-text-secondary">
                The numbers are new now. Please check again.
              </p>
            )}
            {ok && <OkLine ok={ok} />}
            <ErrorLine>{error}</ErrorLine>
            <div className="flex justify-end gap-2.5">
              <button type="button" disabled={busy !== null} onClick={() => void press(false)} className={`${GHOST_BTN} ${SMALL}`}>
                {busy === "deny" ? "Closing…" : "No"}
              </button>
              <button type="button" disabled={busy !== null || ok?.state === "waiting"} onClick={() => void press(true)} className={`${MAIN_BTN} ${SMALL}`}>
                {canAsk(ok) ? (busy === "allow" ? "Asking…" : ok?.state === "late" ? "Ask again" : "Ask for OK") : mustWait(ok) ? "Waiting…" : busy === "allow" ? "Saving…" : "Allow"}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
