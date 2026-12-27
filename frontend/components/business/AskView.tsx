"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged } from "@/lib/businessChats";
import { closeDialog } from "@/lib/businessDialogs";
import { answerAsk, percentText, readAsk, type OpenAsk } from "@/lib/businessWatch";
import { cash } from "@/lib/businessWork";
import { CardContent } from "./BusinessCard";
import { CheckedCard, useChecked } from "./CheckedCard";
import { TimeLeft } from "./OkParts";
import { BOX, ErrorLine, GHOST_BTN, MAIN_BTN, TITLE } from "./parts";
import { useLoaded } from "./useLoaded";

/** One question for an OK: the seller sees the card, the owner or a manager sees the question. */
export function AskView({ id, currency }: { id: string; currency: string }) {
  const { data, error } = useLoaded(id, () => readAsk(id));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  // the card keeps itself up to date from here on
  if (data.mine) return <MyCard key={id} found={data} />;
  return <Question key={`${id}-${data.ask.state}`} found={data} currency={currency} />;
}

function MyCard({ found }: { found: Extract<OpenAsk, { mine: true }> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const checked = useChecked(setBusy, () => {
    closeDialog();
    router.replace("/business/sales");
  }, found.card);
  if (checked.card === null) return <p className="text-text-secondary">This card is closed.</p>;
  return <CheckedCard checked={checked} busy={busy} />;
}

/** What became of it, for the one who answers. */
function endOf({ ask, open, name }: Extract<OpenAsk, { mine: false }>): string | null {
  if (ask.answer === "allowed") return `${ask.by ?? "Somebody"} allowed it. ${name} can save it within 10 minutes.`;
  if (ask.answer === "refused") return `${ask.by ?? "Somebody"} did not allow it.`;
  if (ask.state === "late") return `The 10 minutes are over. ${name} can ask again.`;
  return open ? null : "This card is closed now. There is nothing to answer.";
}

function Question({ found, currency }: { found: Extract<OpenAsk, { mine: false }>; currency: string }) {
  const [now, setNow] = useState(found);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ask, card, name, loss } = now;
  const end = endOf(now);
  const answer = async (allow: boolean) => {
    setBusy(allow ? "yes" : "no");
    setError(null);
    try {
      const next = await answerAsk(ask.id, allow);
      if (!next.mine) setNow(next);
      stockChanged();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <div className="flex shrink-0 items-start gap-3">
        <p className="min-w-0 flex-1 leading-[1.5] [overflow-wrap:anywhere]">
          {ask.limit !== null && `${name} wants to sell ${cash(ask.cut, currency)} (${percentText(ask.percent)}) below the normal price. The limit is ${percentText(ask.limit)}. `}
          {ask.owed !== null && ask.credit_limit !== null && `${ask.limit === null ? `${name} wants to sell on credit. ` : ""}${card.name ?? "The customer"} will owe ${cash(ask.owed, currency)}. The udhaar limit is ${cash(ask.credit_limit, currency)}.`}
          {loss > 0 && <span className="mt-1 block font-medium text-bad">This is {cash(loss, currency)} below the buy price.</span>}
        </p>
        {end === null && <TimeLeft key={ask.until} seconds={ask.left} />}
      </div>
      <div className={`${BOX} shrink-0 pt-3`}>
        <CardContent card={card} />
      </div>
      <ErrorLine>{error}</ErrorLine>
      {end !== null ? (
        <p role="status" className="leading-[1.5] font-medium">{end}</p>
      ) : (
        <div className="flex shrink-0 justify-end gap-2.5">
          <button type="button" disabled={busy !== null} onClick={() => void answer(false)} className={`${GHOST_BTN} max-lg:flex-1`}>
            {busy === "no" ? "Sending…" : "No"}
          </button>
          <button type="button" data-autofocus disabled={busy !== null} onClick={() => void answer(true)} className={`${MAIN_BTN} max-lg:flex-1`}>
            {busy === "yes" ? "Sending…" : "Allow"}
          </button>
        </div>
      )}
    </>
  );
}

/** The page that a notification opens. */
export function AskBody({ id, business }: { id: string; business: MyBusiness }) {
  return (
    <>
      <h1 className={`${TITLE} shrink-0`}>OK for a lower price</h1>
      <AskView id={id} currency={business.shop.currency} />
    </>
  );
}
