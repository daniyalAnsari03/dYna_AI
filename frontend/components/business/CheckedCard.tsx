"use client";

import { said, t } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import { businessErrorCode, businessErrorMessage } from "@/lib/businessApi";
import { stockChanged } from "@/lib/businessChats";
import { say } from "@/lib/businessDialogs";
import { askFor, canAsk, mustWait } from "@/lib/businessWatch";
import { allowCard, changeDeliveryRate, denyCard, type ShownCard } from "@/lib/businessWork";
import { CardContent, CardShell } from "./CardContent";
import { OkLine, useAnswer } from "./OkParts";
import { ErrorLine, GHOST_BTN, MAIN_BTN } from "./parts";
import { ThaanPicker, useThaanQuestion } from "./ThaanPicker";
import { halfWritten } from "./variantParts";

/**
 * A form in two steps: the server works out the card with its figures and
 * warnings, the person looks at it and presses Save. Nothing is saved before.
 */
export function useChecked(setBusy: (busy: boolean) => void, onSaved: (card: ShownCard) => void, first: ShownCard | null = null) {
  const [card, setCard] = useState<ShownCard | null>(first);
  const [renewed, setRenewed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string>();
  const asking = useThaanQuestion();

  useAnswer(card, setCard);

  const work = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setConflict(undefined);
    try {
      await task();
    } catch (reason) {
      setConflict(businessErrorCode(reason));
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  /** every check is a new card with its own id */
  const send = (call: (requestId: string) => Promise<{ card: ShownCard }>): Promise<void> =>
    work(async () => {
      setRenewed(false);
      try {
        setCard((await asking.send(() => call(crypto.randomUUID()))).card);
      } catch (reason) {
        if (!asking.asked(reason, () => void send(call))) throw reason;
      }
    });
  const check = (call: (requestId: string) => Promise<{ card: ShownCard }>) => {
    asking.fresh();
    return send(call);
  };
  const back = () => {
    // the card is not used any more; it would end by itself after a day
    if (card !== null) void denyCard(card).catch(() => undefined);
    setCard(null);
    setError(null);
    setConflict(undefined);
  };
  const save = () =>
    work(async () => {
      if (card === null) return;
      const decision = await allowCard(card);
      if (decision.outcome === "failed") return setError(said(decision.say));
      if (decision.outcome === "renewed") {
        setCard(decision.card);
        setRenewed(true);
        return;
      }
      if (decision.outcome === "needs_ok" || decision.card.ok) return setCard(decision.card);
      if (decision.card.state !== "saved") return setError(t("This card is closed. Go back and try again."));
      stockChanged();
      say(decision.card.saved === null ? t("Saved") : said(decision.card.saved));
      onSaved(decision.card);
    });
  const ask = () =>
    work(async () => {
      if (card !== null) setCard((await askFor(card)).card);
    });
  const pickRate = (rate: "retail" | "wholesale") => work(async () => {
    if (card?.card.delivery) {
      const next = await changeDeliveryRate(card, rate);
      setCard(next.card);
      setRenewed(false);
    }
  });
  return { card, renewed, conflict, error, setError, check, pickRate, back, save, ask, asking };
}

export type Checked = ReturnType<typeof useChecked>;

/** The card with Back and Save, in the place of the form. */
export function CheckedCard({ checked, busy, saveLabel = t("Save") }: { checked: Checked; busy: boolean; saveLabel?: string }) {
  const { card, renewed, error, back, save, ask } = checked;
  if (card === null) return null;
  const { ok } = card;
  return (
    <>
      {renewed && <p className="leading-[1.5] text-text-secondary">{t("Some numbers changed. Please check and save again.")}</p>}
      <CardShell>
        <CardContent card={card.card} pickRate={checked.pickRate} busy={busy} />
      </CardShell>
      {ok && <OkLine ok={ok} />}
      <ErrorLine>{error}</ErrorLine>
      <div className="flex shrink-0 justify-end gap-2.5">
        <button type="button" disabled={busy} onClick={back} className={`${GHOST_BTN} max-lg:flex-1`}>
          {card.card.delivery ? t("No") : t("Back")}
        </button>
        {canAsk(ok) ? (
          <button type="button" data-autofocus disabled={busy} onClick={() => void ask()} className={`${MAIN_BTN} max-lg:flex-1`}>
            {busy ? t("Asking…") : ok?.state === "late" ? t("Ask again") : t("Ask for OK")}
          </button>
        ) : (
          ok?.state !== "refused" && (
            <button type="button" data-autofocus disabled={busy || mustWait(ok)} onClick={() => void save()} className={`${MAIN_BTN} max-lg:flex-1`}>
              {busy ? t("Saving…") : mustWait(ok) ? t("Waiting…") : card.card.delivery ? t("Allow") : saveLabel}
            </button>
          )
        )}
      </div>
    </>
  );
}

/** The form keeps what was typed while the card is open. */
export function CheckedForm({
  checked,
  busy,
  onCheck,
  saveLabel,
  checkLabel = t("Continue"),
  children,
}: {
  checked: Checked;
  busy: boolean;
  onCheck: () => void;
  saveLabel?: string;
  checkLabel?: string;
  children: ReactNode;
}) {
  if (checked.card !== null) return <CheckedCard checked={checked} busy={busy} saveLabel={saveLabel} />;
  if (checked.asking.question !== null) return <ThaanPicker asking={checked.asking} busy={busy} />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const word = halfWritten(event.currentTarget);
        if (word !== null) checked.setError(word);
        else onCheck();
      }}
    >
      {children}
      <ErrorLine>{checked.error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Checking…") : checkLabel}
      </button>
    </form>
  );
}
