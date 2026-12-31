"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import { checkThaans, groupTitle, hasThaans, looseOf, proposed, readLengths, readStock, stockWord, sum, thaanOf, type Division, type StockGroup, type StockParts } from "@/lib/businessStock";
import { amount, type Product } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { BOX, ErrorLine, GHOST_BTN } from "./parts";
import { FIELD } from "./SetupFields";
import { useLoaded } from "./useLoaded";
import { Dot } from "./variantParts";

/** The stock of the days before thaans: the owner writes how it lies, the app never does it by itself. */

type Undivided = { product: Product; at: number; group: StockGroup; which: "old" | "new" | null; loose: number };
/** The cloth that was never written as thaans. */
const undivided = (rows: readonly Product[], parts: StockParts | null): Undivided[] =>
  rows.flatMap((product) => {
    const groups = parts?.[product.id]?.groups ?? [];
    if (!hasThaans(product, parts?.[product.id])) return [];
    return groups.flatMap((group, at) => (looseOf(group) > 0 ? [{ product, at, group, which: stockWord(groups, at), loose: looseOf(group) }] : []));
  });

/** Every length stands there to be changed. Nothing is divided before the person has seen the card and pressed Save. */
export function DivideForm({ id, name, rows, currency, busy, setBusy }: { id: string; name: string; rows: readonly Product[]; currency: string; busy: boolean; setBusy: (busy: boolean) => void }) {
  const { data, error } = useLoaded(`divide-${id}`, () => readStock(id));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  const open = undivided(rows, data.parts);
  if (open.length === 0) return <p className="leading-[1.5]">{t("All stock of")}{" "}{name}{" "}{t("is divided into thaans already.")}</p>;
  return <Divide open={open} parts={data.parts} currency={currency} busy={busy} setBusy={setBusy} />;
}

function Divide({ open, parts, currency, busy, setBusy }: { open: Undivided[]; parts: StockParts; currency: string; busy: boolean; setBusy: (busy: boolean) => void }) {
  const key = ({ product, at }: Undivided) => `${product.id}-${at}`;
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(open.map((row) => {
    const length = thaanOf(row.product)?.contains;
    return [key(row), length === undefined ? "" : proposed(row.loose, length).join(", ")];
  })));
  const checked = useChecked(setBusy, closeDialog);
  const submit = () => {
    const items: Division[] = [];
    for (const row of open) {
      const text = texts[key(row)] ?? "";
      if (text.trim() === "") continue;
      const thaans = readLengths(text);
      const { product, group, which } = row;
      const name = product.colour ?? product.name;
      if (thaans === null) return checked.setError(t`${name}: write the length of each thaan, like 25, 25, 20.`);
      if (sum(thaans) > row.loose) return checked.setError(t`${name}: these thaans are ${amount(sum(thaans))} ${product.base_unit}, but only ${amount(row.loose)} ${product.base_unit} are there.`);
      items.push({ product_id: product.id, which, rate: typeof group.cost === "number" ? group.cost : null, each: null, thaans });
    }
    if (items.length === 0) return checked.setError(t("Write the thaans of at least one colour."));
    void checked.check((id) => checkThaans(id, items, false));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      <p className="leading-[1.5] text-text-secondary">{t("Write how long each thaan is. Change what is different in your shop. The stock and its value stay the same.")}</p>
      <div className={`${BOX} shrink-0`}>
        {open.map((row) => {
          const { product, at, loose } = row;
          const lengths = readLengths(texts[key(row)] ?? "");
          const groups = parts[product.id]!.groups;
          return (
            <div key={key(row)} className="flex flex-col gap-2 border-t border-row-line px-4 py-3 first:border-t-0">
              <p className="flex justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <Dot colour={product.colour} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{product.colour ?? product.name}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  {amount(loose)} {product.base_unit}
                  {(groups.length > 1 || typeof groups[at]!.cost === "number") && <span className="block text-[12.5px] text-text-secondary">{groupTitle(groups, at, currency)}</span>}
                </span>
              </p>
              <input
                aria-label={t`Thaans of ${product.colour ?? product.name}${row.which === null ? "" : row.which === "old" ? t(", old stock") : t(", new stock")}`}
                className={`${FIELD} tabular-nums`}
                value={texts[key(row)] ?? ""}
                placeholder="25, 25, 20"
                autoComplete="off"
                maxLength={2500}
                onChange={(event) => {
                  const text = event.target.value;
                  checked.setError(null);
                  setTexts((now) => ({ ...now, [key(row)]: text }));
                }}
              />
              <p className="text-[12.5px] text-text-secondary">{lengths === null ? t("Write only numbers") : lengths.length === 0 ? t("Stays as it is") : t`${lengths.length} thaan, ${amount(sum(lengths))} ${product.base_unit}`}</p>
            </div>
          );
        })}
      </div>
    </CheckedForm>
  );
}

/** "Not divided into thaans yet" with the way to do it, for the owner and managers. */
export function DivideNote({ rows, parts, id, name }: { rows: Product[]; parts: StockParts | null; id: string; name: string }) {
  if (undivided(rows, parts).length === 0) return null;
  return (
    <button type="button" onClick={() => openDialog({ kind: "divide", id, name, rows })} className={`${GHOST_BTN} w-full shrink-0`}>
      {t("Divide the stock into thaans")}
    </button>
  );
}
