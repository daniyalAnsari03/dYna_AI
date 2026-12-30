"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { STEP_MOTION } from "@/components/chat/constants";
import Icon from "@/components/ui/icons";
import { askInChat, changeChatRate, decide, isRenewed, putCard } from "@/lib/businessChats";
import { canAsk, mustWait } from "@/lib/businessWatch";
import type { CardState, ShownCard } from "@/lib/businessWork";
import { BillRow } from "./BillRow";
import { CardContent, CardShell, savedWords, ShortSide } from "./CardContent";
import { Named } from "./DataView";
import { OkLine, useAnswer } from "./OkParts";
import { ErrorLine, GHOST_BTN, MAIN_BTN, Pill } from "./parts";

const CLOSED: Record<Exclude<CardState, "open" | "saved">, string | null> = {
  denied: null,
  replaced: "There is a newer card.",
  expired: "This card is more than 1 day old.",
};

/** What kind of card it is, by the question it asked. */
const KINDS: Readonly<Record<string, string>> = {
  "Save this product?": "New product",
  "Add these products?": "New products",
  "Save these changes?": "Changes",
  "Remove this product from the list?": "Removed",
  "Save this price?": "Price",
  "Save these prices?": "Prices",
  "Save this stock change?": "Stock",
  "Save this count?": "Stock count",
  "Save this set?": "New set",
  "Change this set?": "Changes",
  "Remove this set?": "Removed",
  "Save this customer?": "New customer",
  "Save this supplier?": "New supplier",
  "Save this person?": "New person",
  "Save this sale?": "Sale",
  "Save this exchange?": "Exchange",
  "Take these goods back?": "Return",
  "Cancel this sale?": "Cancelled",
  "Save this payment?": "Payment",
  "Save this supplier bill?": "Supplier bill",
  "Send these goods back?": "Return",
  "Cancel this supplier bill?": "Cancelled",
  "Save this expense?": "Expense",
  "Cancel this expense?": "Cancelled",
  "Save this order?": "Order",
  "Save this quotation?": "Price offer",
  "Cancel this order?": "Cancelled",
  "Give these goods to show?": "Given to show",
  "Did these goods come back?": "Came back",
  "Save these goods as sold?": "Sale",
  "Deliver this order?": "Delivered",
  "Add this place?": "New place",
  "Remove this place?": "Removed",
  "Save this name?": "New name",
  "Move these goods?": "Moved",
  "Move this money?": "Moved",
  "Save these special prices?": "Special prices",
  "Change these special prices?": "Changes",
  "Remove this price list?": "Removed",
  "Save this area?": "Area",
  "Save money the owner puts in?": "Owner money",
  "Save money the owner takes out?": "Owner money",
  "Save this money?": "Day closing",
  "Close the day?": "Day closing",
  "Save this GST rate?": "GST",
  "Save this attendance?": "Attendance",
  "Save this advance?": "Advance",
  "Pay this salary?": "Salary",
  "Cancel this salary?": "Cancelled",
};

const SMALL = "max-lg:!h-[38px] max-lg:flex-1 max-lg:!rounded-[19px] max-lg:!text-[15px]";

/** A card of the chat. Nothing is saved before Allow; afterwards it folds to one line. */
export default function BusinessCard({ chatId, shown }: { chatId: string; shown: ShownCard }) {
  const reducedMotion = useReducedMotion();
  const [busy, setBusy] = useState<"allow" | "deny" | "rate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const { card, state, ok } = shown;
  const open = state === "open";
  const saved = state === "saved";
  const words = saved
    ? savedWords(shown.saved, card)
    : { title: "Not saved", sub: [ok?.state === "refused" ? ok.say : open ? null : CLOSED[state], card.name].filter(Boolean).join(" · ") };
  const kind = saved && unfolded ? KINDS[card.title] : undefined;
  const category = card.lines.find((line) => line.label === "Category")?.value;

  useAnswer(shown, (next) => putCard(chatId, next));

  const choose = async (rate: "retail" | "wholesale") => {
    if (busy || !open) return;
    setBusy("rate");
    setError(null);
    setError(await changeChatRate(chatId, shown, rate));
    setBusy(null);
  };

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
      className="ui-step-in min-w-0"
    >
      <CardShell>
        {!open && (
          <button type="button" aria-expanded={unfolded} onClick={() => setUnfolded((now) => !now)} className="biz-head outline-none focus-visible:bg-card-strip">
            <span aria-hidden="true" className={`biz-mark ${saved ? "bg-btn text-btn-text" : "bg-card-icon-bg text-card-icon"}`}>
              <Icon name={saved ? "check" : "close"} strokeWidth={saved ? 3 : 2} />
            </span>
            <span className="min-w-0 flex-1">
              <span role="status" className="biz-title block">
                {words.title}
              </span>
              {words.sub !== "" && <span className="biz-sub block">{words.sub}</span>}
            </span>
            {saved && !unfolded && <ShortSide card={card} />}
            {kind === undefined ? <Icon name="chevronDown" strokeWidth={2} className={`biz-chevron ${unfolded ? "rotate-180" : ""}`} /> : <span className="biz-kind">{kind}</span>}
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
            <div className="biz-head">
              <span aria-hidden="true" className="biz-mark bg-card-icon-bg text-card-icon">
                <Icon name="shieldPlain" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="biz-title">{card.title}</h3>
                {card.name !== null && <p className="biz-sub"><Named name={card.name}>{[card.name, typeof category === "string" ? category : null].filter(Boolean).join(" · ")}</Named></p>}
              </div>
              {isRenewed(shown.id) && <Pill>New numbers</Pill>}
            </div>
          )}
          <div className="border-t border-card-line">
            <CardContent card={card} headed={!open || card.name !== null} pickRate={open ? choose : undefined} busy={busy !== null} />
          </div>
          {open && (
            <div className="biz-foot">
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
        {shown.bill !== undefined && <BillRow bill={shown.bill} />}
      </CardShell>
    </div>
  );
}
