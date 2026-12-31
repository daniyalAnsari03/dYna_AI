"use client";

import { t } from "@/lib/businessWords";
import { useRef, useState, type ReactNode } from "react";
import { choosable, groupTitle, questionIn, readStock, stockWord, sum, type Choice, type StockQuestion } from "@/lib/businessStock";
import { useBusiness } from "@/lib/businessStore";
import { amount, withChoices } from "@/lib/businessWork";
import { isApiError } from "@/lib/errors";
import { Named } from "./DataView";
import { ErrorLine, GHOST_BTN, MAIN_BTN } from "./parts";
import { startOf, THAAN, THAANS } from "./StockTable";
import { useLoaded } from "./useLoaded";

/**
 * The server asks when it cannot know which thaan is cut. The form then shows
 * the thaans, and the same call goes again with the answer of the person.
 */
export function useThaanQuestion() {
  const [question, setQuestion] = useState<StockQuestion | null>(null);
  const choices = useRef<readonly Choice[]>([]);
  const again = useRef<() => void>(() => undefined);
  return {
    question,
    /** a new call of the form: what was picked before counts no more */
    fresh: () => {
      choices.current = [];
    },
    send: <T,>(call: () => T) => withChoices(choices.current, call),
    /** true when the answer of the server is this question */
    asked: (reason: unknown, retry: () => void) => {
      const next = isApiError(reason) ? questionIn(reason.body) : null;
      if (next === null) return false;
      again.current = retry;
      setQuestion(next);
      return true;
    },
    pick: (choice: Choice) => {
      choices.current = [...choices.current.filter((one) => one.product_id !== choice.product_id), choice];
      setQuestion(null);
      again.current();
    },
    close: () => setQuestion(null),
  };
}
export type Asking = ReturnType<typeof useThaanQuestion>;

/** Old or new stock, and which thaan: the person chooses, never the app. */
export function ThaanPicker({ asking: { question, pick, close }, busy }: { asking: Asking; busy: boolean }) {
  return question === null ? null : <Picker key={question.product_id} question={question} busy={busy} onPick={pick} onBack={close} />;
}

function Picker({ question, busy, onPick, onBack }: { question: StockQuestion; busy: boolean; onPick: (choice: Choice) => void; onBack: () => void }) {
  const state = useBusiness();
  const currency = state.status === "ready" ? state.business.shop.currency : "PKR";
  const { product_id, name, unit, need, count } = question;
  const { data, error } = useLoaded(`pick-${product_id}`, () => readStock(product_id));
  const [picked, setPicked] = useState<readonly string[]>([]);
  const part = data?.parts[product_id];
  if (part === undefined) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  const groups = choosable(part, question);
  const all = groups.flatMap(({ thaans }) => thaans);
  const loose = picked.find((key) => key.startsWith("loose-"));
  const chosen = loose === undefined ? sum(all.filter((thaan) => picked.includes(thaan.id)).map((thaan) => thaan.gaz)) : (groups.find(({ at }) => `loose-${at}` === loose)?.loose ?? 0);
  // whole thaans were asked for: that many are enough, also when one of them is shorter
  const enough = chosen >= need || (typeof count === "number" && loose === undefined && picked.length === count);
  const press = (key: string) =>
    setPicked((now) => (now.includes(key) ? now.filter((one) => one !== key) : key.startsWith("loose-") ? [key] : [...now.filter((one) => !one.startsWith("loose-")), key]));
  const tile = (key: string, small: ReactNode, large: string) => (
    <button key={key} type="button" aria-pressed={picked.includes(key)} onClick={() => press(key)} className={`${THAAN} ui-focus w-full ${picked.includes(key) ? "!border-btn !bg-sel" : ""}`}>
      <span className="block text-[12px] text-text-secondary">{small}</span>
      <span className="block font-semibold tabular-nums">{large}</span>
    </button>
  );
  const use = () => {
    if (loose === undefined) return onPick({ product_id, which: null, rate: null, thaan_gaz: null, thaans: [...picked] });
    const at = Number(loose.slice(6));
    const cost = part.groups[at]!.cost;
    onPick({ product_id, which: stockWord(part.groups, at), rate: typeof cost === "number" ? cost : null, thaan_gaz: 0, thaans: null });
  };
  return (
    <section aria-label={t`Which thaan of ${name}`} className="flex flex-col gap-3.5">
      <div>
        <h3 className="font-semibold">{t("From which thaan?")}</h3>
        <p className="mt-0.5 leading-[1.5] text-text-secondary"><Named name={name}>{`${name}, ${typeof count === "number" ? t`${count} thaan` : `${amount(need)} ${unit}`}`}</Named></p>
      </div>
      {groups.map(({ at, thaans, loose: rest }) => (
        <div key={at}>
          <p className="pb-2 text-[14px] text-text-secondary">{groupTitle(part.groups, at, currency)}</p>
          <div className={THAANS}>
            {thaans.map((thaan) => tile(thaan.id, t`Thaan ${startOf(part.groups, at) + part.groups[at]!.thaans.indexOf(thaan) + 1}`, `${amount(thaan.gaz)} ${unit}`))}
            {rest > 0 && tile(`loose-${at}`, t("Not divided"), `${amount(rest)} ${unit}`)}
          </div>
        </div>
      ))}
      <p className={`text-[13px] ${picked.length > 0 && !enough ? "text-bad" : "text-text-secondary"}`}>
        {picked.length === 0 ? t("Press the thaan you cut.") : !enough ? t`${amount(chosen)} ${unit} chosen, ${amount(Math.round((need - chosen) * 1000) / 1000)} ${unit} more needed` : t`${amount(chosen)} ${unit} chosen`}
      </p>
      <div className="flex shrink-0 gap-2.5">
        <button type="button" disabled={busy} onClick={onBack} className={`${GHOST_BTN} flex-1`}>{t("Back")}</button>
        <button type="button" disabled={busy || picked.length === 0 || !enough} onClick={use} className={`${MAIN_BTN} flex-1`}>{busy ? t("Checking…") : t("Use this")}</button>
      </div>
    </section>
  );
}
