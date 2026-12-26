"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { STEP_MOTION } from "@/components/chat/constants";
import Icon from "@/components/ui/icons";
import { askInChat, decide, isRenewed, putCard } from "@/lib/businessChats";
import { canAsk, mustWait } from "@/lib/businessWatch";
import type { Card, CardState, ShownCard } from "@/lib/businessWork";
import { CellText, DataTable } from "./DataView";
import { OkLine, useAnswer } from "./OkParts";
import { ErrorLine, GHOST_BTN, MAIN_BTN, Pill } from "./parts";

/** What will be saved: the server wrote every word and figure of it. */
export function CardContent({ card }: { card: Card }) {
  const { name, lines, table, total, warnings } = card;
  return (
    <>
      {name !== null && <p className="px-[17px] pb-3 text-[15px] font-medium [overflow-wrap:anywhere] max-lg:px-4">{name}</p>}
      {table !== null && (
        <div className="border-t border-card-line">
          <DataTable columns={table.columns} rows={table.rows} label={card.title} />
          {table.more > 0 && (
            <p className="border-t border-row-line px-[17px] py-2.5 text-[12.5px] text-text-secondary max-lg:px-4">and {table.more} more</p>
          )}
        </div>
      )}
      {(lines.length > 0 || total !== null) && (
        <dl className="flex flex-col gap-1.5 border-t border-row-line px-[17px] py-3.5 leading-[1.4] max-lg:px-4 max-lg:text-[15px]">
          {lines.map((line, index) => (
            <div key={index} className="flex justify-between gap-5">
              <dt className="shrink-0 text-text-secondary max-w-[55%]">{line.label}</dt>
              <dd className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">
                <CellText value={line.value} />
              </dd>
            </div>
          ))}
          {total !== null && (
            <div className="flex justify-between gap-5 font-semibold">
              <dt>{total.label}</dt>
              <dd className="text-right tabular-nums">{total.value}</dd>
            </div>
          )}
        </dl>
      )}
      {warnings.length > 0 && (
        <div className="flex items-start gap-2.5 border-t border-row-line px-[17px] py-3 text-[13px] leading-[1.45] max-lg:px-4 max-lg:text-[14px]">
          <Pill tone="bad">Check</Pill>
          <ul className="flex min-w-0 flex-col gap-1">
            {warnings.map((warning, index) => (
              <li key={index} className="[overflow-wrap:anywhere]">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

const CLOSED: Record<Exclude<CardState, "open" | "saved">, string> = {
  denied: "Not saved",
  replaced: "Not saved. There is a newer card.",
  expired: "Not saved. This card is more than 1 day old.",
};

const SMALL = "max-lg:!h-[38px] max-lg:flex-1 max-lg:!rounded-[19px] max-lg:!text-[15px]";

/** A card of the chat. Nothing is saved before Allow; afterwards it folds to one line. */
export default function BusinessCard({ chatId, shown }: { chatId: string; shown: ShownCard }) {
  const reducedMotion = useReducedMotion();
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const { card, state, ok } = shown;
  const open = state === "open";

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
          className="flex min-h-[46px] w-full items-center gap-2.5 px-[17px] py-2.5 text-left outline-none focus-visible:bg-card-strip max-lg:px-4"
        >
          <Icon name={state === "saved" ? "check" : "close"} size={17} strokeWidth={2} className={state === "saved" ? "" : "text-text-secondary"} />
          <span role="status" className={`min-w-0 flex-1 leading-[1.4] [overflow-wrap:anywhere] ${state === "saved" ? "font-medium" : "text-text-secondary"}`}>
            {state === "saved" ? (shown.saved ?? "Saved") : `${ok?.state === "refused" ? `Not saved. ${ok.say}` : CLOSED[state]}${card.name === null ? "" : `: ${card.name}`}`}
          </span>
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
          <div className="flex min-h-[46px] items-center gap-2.5 px-[17px] py-2.5 max-lg:px-4">
            <Icon name="shieldPlain" size={17} />
            <h3 className="min-w-0 flex-1 font-semibold max-lg:text-[16px]">{card.title}</h3>
            {isRenewed(shown.id) && <Pill>New numbers</Pill>}
          </div>
        )}
        <CardContent card={card} />
        {open && (
          <div className="flex flex-col gap-2.5 px-[17px] pb-[17px] pt-1 max-lg:px-4 max-lg:pb-3.5">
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
