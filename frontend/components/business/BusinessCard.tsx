"use client";

import { said, t } from "@/lib/businessWords";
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
  get replaced() { return t("There is a newer card."); },
  get expired() { return t("This card is more than 1 day old."); },
};

/** What kind of card it is, by the question it asked. */
const KINDS: Readonly<Record<string, string>> = {
  get "Save this product?"() { return t("New product"); },
  get "Add these products?"() { return t("New products"); },
  get "Save these changes?"() { return t("Changes"); },
  get "Remove this product from the list?"() { return t("Removed"); },
  get "Save this price?"() { return t("Price"); },
  get "Save these prices?"() { return t("Prices"); },
  get "Save this stock change?"() { return t("Stock"); },
  get "Save this count?"() { return t("Stock count"); },
  get "Save this set?"() { return t("New set"); },
  get "Change this set?"() { return t("Changes"); },
  get "Remove this set?"() { return t("Removed"); },
  get "Save this customer?"() { return t("New customer"); },
  get "Save this supplier?"() { return t("New supplier"); },
  get "Save this person?"() { return t("New person"); },
  get "Save this sale?"() { return t("Sale"); },
  get "Save this exchange?"() { return t("Exchange"); },
  get "Take these goods back?"() { return t("Return"); },
  get "Cancel this sale?"() { return t("Cancelled"); },
  get "Save this payment?"() { return t("Payment"); },
  get "Save this supplier bill?"() { return t("Supplier bill"); },
  get "Send these goods back?"() { return t("Return"); },
  get "Cancel this supplier bill?"() { return t("Cancelled"); },
  get "Save this expense?"() { return t("Expense"); },
  get "Cancel this expense?"() { return t("Cancelled"); },
  get "Save this order?"() { return t("Order"); },
  get "Save this quotation?"() { return t("Price offer"); },
  get "Cancel this order?"() { return t("Cancelled"); },
  get "Give these goods to show?"() { return t("Given to show"); },
  get "Did these goods come back?"() { return t("Came back"); },
  get "Save these goods as sold?"() { return t("Sale"); },
  get "Deliver this order?"() { return t("Delivered"); },
  get "Add this place?"() { return t("New place"); },
  get "Remove this place?"() { return t("Removed"); },
  get "Save this name?"() { return t("New name"); },
  get "Move these goods?"() { return t("Moved"); },
  get "Move this money?"() { return t("Moved"); },
  get "Save these special prices?"() { return t("Special prices"); },
  get "Change these special prices?"() { return t("Changes"); },
  get "Remove this price list?"() { return t("Removed"); },
  get "Save this area?"() { return t("Area"); },
  get "Save money the owner puts in?"() { return t("Owner money"); },
  get "Save money the owner takes out?"() { return t("Owner money"); },
  get "Save this money?"() { return t("Day closing"); },
  get "Close the day?"() { return t("Day closing"); },
  get "Save this GST rate?"() { return t("GST"); },
  get "Save this attendance?"() { return t("Attendance"); },
  get "Save this advance?"() { return t("Advance"); },
  get "Pay this salary?"() { return t("Salary"); },
  get "Cancel this salary?"() { return t("Cancelled"); },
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
    : { title: t("Not saved"), sub: [ok?.state === "refused" ? said(ok.say) : open ? null : CLOSED[state], card.name].filter(Boolean).join(" · ") };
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
      aria-label={card.name === null ? said(card.title) : `${said(card.title)} ${card.name}`}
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
                <h3 className="biz-title">{said(card.title)}</h3>
                {card.name !== null && <p className="biz-sub"><Named name={card.name}>{[card.name, typeof category === "string" ? category : null].filter(Boolean).join(" · ")}</Named></p>}
              </div>
              {isRenewed(shown.id) && <Pill>{t("New numbers")}</Pill>}
            </div>
          )}
          <div className="border-t border-card-line">
            <CardContent card={card} headed={!open || card.name !== null} pickRate={open ? choose : undefined} busy={busy !== null} />
          </div>
          {open && (
            <div className="biz-foot">
              {isRenewed(shown.id) && (
                <p className="text-[13px] leading-[1.45] text-text-secondary">
                  {t("The numbers are new now. Please check again.")}
                </p>
              )}
              {ok && <OkLine ok={ok} />}
              <ErrorLine>{error}</ErrorLine>
              <div className="flex justify-end gap-2.5">
                <button type="button" disabled={busy !== null} onClick={() => void press(false)} className={`${GHOST_BTN} ${SMALL}`}>
                  {busy === "deny" ? t("Closing…") : t("No")}
                </button>
                <button type="button" disabled={busy !== null || ok?.state === "waiting"} onClick={() => void press(true)} className={`${MAIN_BTN} ${SMALL}`}>
                  {canAsk(ok) ? (busy === "allow" ? t("Asking…") : ok?.state === "late" ? t("Ask again") : t("Ask for OK")) : mustWait(ok) ? t("Waiting…") : busy === "allow" ? t("Saving…") : t("Allow")}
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
