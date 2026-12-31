"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import { openDialog } from "@/lib/businessDialogs";
import { checkExchange, METHODS, returnable, today, type Method, type Sale } from "@/lib/businessSales";
import { rateFor } from "@/lib/businessRates";
import { across, coloursOf, isStyle, listGoods, readStyle, same, type Goods } from "@/lib/businessStyles";
import { amount, cash, typedNumber, unitsOf } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Named } from "./DataView";
import { ChoiceField, TextField } from "./forms";
import { BOX } from "./parts";
import { Finder, lineOf, linesTotal, pricesOf, readLines, saleNumber, useSpecials, type Line } from "./SaleForms";
import { SmallBox } from "./StyleForms";
import { BackRows, goodsRow, SmallMenu, UnitSeg } from "./StyleLines";
import { useLoaded } from "./useLoaded";
import { Lines } from "./variantParts";

/** What goes out: one product, with the size and colour picked. row: undefined until both are chosen. */
type Out = { goods: Goods; colour: string | null; size: string | null; qty: string; unit: string };
const outOf = (goods: Goods): Out => ({
  goods, colour: null, size: null, qty: "1", unit: lineOf(goods).unit,
  ...(isStyle(goods) ? { colour: goods.colours.length === 1 ? goods.colours[0]! : null, size: goods.sizes.length === 1 ? goods.sizes[0]! : null } : {}),
});
const rowOf = ({ goods, colour, size }: Out) => (isStyle(goods) ? goods.rows.find((row) => same(row.colour, colour) && same(row.size, size)) : goods);

/** Goods back and other goods out, in one card. */
export default function ExchangeForm({ sale, currency, busy, setBusy }: { sale: Sale; currency: string; busy: boolean; setBusy: (busy: boolean) => void }) {
  // the first product of the bill is the likely one to go out in another size
  const { data } = useLoaded(`exchange-${sale.no}`, async () => {
    const styles = sale.items.flatMap((item) => (item.style_id ? [item.style_id] : []));
    return styles.length === 0 ? "none" : readStyle(styles[0]!).catch(() => "none" as const);
  });
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [chosen, setOuts] = useState<Out[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [credit, setCredit] = useState(sale.person !== null && sale.open > 0);
  const [method, setMethod] = useState<Method>("cash");
  const [note, setNote] = useState("");
  const kind = sale.price_kind ?? "retail";
  const special = useSpecials(sale.person);
  const checked = useChecked(setBusy, (card) => {
    const no = saleNumber(card.saved);
    openDialog({ kind: "sale", no: Number.isNaN(no) ? sale.no : no });
  });
  if (data === null) return <p role="status" className="text-text-secondary">{t("Loading…")}</p>;

  const items = returnable(sale);
  const prices = pricesOf(sale.items);
  const outs = chosen ?? (data === "none" ? [] : [outOf(data)]);
  const change = (at: number, next: Partial<Out>) => {
    checked.setError(null);
    setOuts(outs.map((out, index) => (index === at ? { ...out, ...next } : out)));
  };
  const lines = outs.flatMap((out): Line[] => {
    const product = rowOf(out);
    return product === undefined ? [] : [{ product, qty: out.qty, unit: out.unit }];
  });
  // the value of a line is what was really paid for it, after discounts
  const back = Math.round(items.reduce((sum, item) => {
    const same = sale.items.filter((line) => line.product_id === item.product_id);
    const net = same.reduce((all, line) => all + line.net, 0) / same.reduce((all, line) => all + line.base_qty, 0);
    const size = same[0]!.base_qty / same[0]!.qty;
    return sum + (typedNumber(typed[item.product_id] ?? "") || 0) * size * net;
  }, 0) * 100) / 100;
  const out = lines.length < outs.length || lines.length === 0 ? null : linesTotal(lines, kind, special);
  const diff = out === null || back === 0 ? null : Math.round((out - back) * 100) / 100;

  const submit = () => {
    const came: { product_id: string; qty: number; unit: string }[] = [];
    for (const { product_id, name, unit } of items) {
      const qty = typedNumber(typed[product_id] ?? "");
      if (qty === null || qty === 0) continue;
      if (Number.isNaN(qty)) return checked.setError(t`${name}: write how many, as a number.`);
      came.push({ product_id, qty, unit });
    }
    if (came.length === 0) return checked.setError(t("Write how many came back."));
    const open = outs.find((item) => rowOf(item) === undefined);
    if (open !== undefined) {
      const missing = isStyle(open.goods) && open.goods.colours.length > 0 && open.colour === null ? t("choose the colour.") : isStyle(open.goods) && open.size === null ? t("choose the size.") : t("this size is not there in this colour.");
      return checked.setError(`${open.goods.name}: ${missing}`);
    }
    if (outs.length === 0) return checked.setError(t("Choose what goes out."));
    const read = readLines(lines, kind, special);
    if ("mistake" in read) return checked.setError(read.mistake);
    void checked.check((id) => checkExchange(id, sale.no, { back: came, out: read.items, settle: credit ? "credit" : "money", method, note: note.trim() || null, date: today() }));
  };

  return (
    <CheckedForm checked={checked} busy={busy} checkLabel={t("Check the exchange")} onCheck={submit}>
      <div>
        <p className="mb-1.5 font-medium">{t("Comes back")}</p>
        <BackRows items={items.map((item) => ({ ...item, price: prices.get(item.product_id) ?? null }))} typed={typed} currency={currency} onType={(id, value) => setTyped((now) => ({ ...now, [id]: value }))} />
      </div>
      <div>
        <p className="mb-1.5 font-medium">{t("Goes out")}</p>
        {outs.map((item, at) => {
          const { goods } = item;
          const row = rowOf(item);
          const units = isStyle(goods) ? unitsOf(goods.rows[0]!) : unitsOf(goods);
          const left = (colour: string | null, size: string | null) => {
            if (!isStyle(goods)) return undefined;
            const rows = goods.rows.filter((one) => (colour === null || same(one.colour, colour)) && (size === null || same(one.size, size)));
            const stock = rows.reduce((sum, one) => sum + one.stock, 0);
            return stock <= 0 ? t("Out") : t`${amount(stock)} left`;
          };
          return (
            <fieldset key={`${goods.id}-${at}`} className={`${BOX} mb-2.5 min-w-0`}>
              <legend className="sr-only">{goods.name}</legend>
              <div className="flex items-start justify-between gap-3 px-4 pb-2.5 pt-3">
                <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
                  <Named name={goods.name} colours={coloursOf(goods)} />
                  {row !== undefined && <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">{amount(row.stock)} {row.base_unit}{" "}{t("in stock")}</span>}
                </p>
                <button type="button" aria-label={t`Remove ${goods.name} from what goes out`} onClick={() => setOuts(outs.filter((_, index) => index !== at))} className="ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text">
                  <Icon name="close" size={17} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5">
                {isStyle(goods) && goods.colours.length > 0 && (
                  <SmallMenu label={t("Colour")} dots value={item.colour} className="w-[132px] shrink-0 max-lg:w-[128px]" words={goods.colours.map((word) => ({ word, hint: left(word, item.size) }))} onPick={(colour) => change(at, { colour })} />
                )}
                {isStyle(goods) && goods.sizes.length > 0 && (
                  <SmallMenu label={t("Size")} value={item.size} className="w-[100px] shrink-0 max-lg:w-[84px]" words={across(goods.sizes).map((word) => ({ word: word!, hint: left(item.colour, word) }))} onPick={(size) => change(at, { size })} />
                )}
                <SmallBox label={t`${goods.name}, how many go out`} value={item.qty} after={units.length > 1 ? undefined : item.unit} className="min-w-[84px] flex-1" onChange={(qty) => change(at, { qty })} />
                <UnitSeg units={units} value={item.unit} onPick={(unit) => change(at, { unit })} />
              </div>
            </fieldset>
          );
        })}
        {finding || outs.length === 0 ? (
          <Finder<Goods>
            label={t("Product that goes out")}
            autoFocus={finding}
            find={async (query) => (await listGoods({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
            row={(item) => goodsRow(item, rateFor(item, kind)?.rate ?? null)}
            onPick={(item) => {
              checked.setError(null);
              setFinding(false);
              setOuts([...outs, outOf(item)]);
            }}
            none={t("No product was found.")}
          />
        ) : (
          <button type="button" onClick={() => setFinding(true)} className="ui-focus inline-flex items-center gap-1.5 rounded text-text-secondary hover:text-text max-lg:py-1.5">
            <Icon name="plus" size={15} />{" "}{t("Other product")}
          </button>
        )}
      </div>
      {diff !== null && out !== null && (
        <Lines
          rows={[
            [t("Comes back"), cash(back, currency)],
            [t("Goes out"), cash(out, currency)],
            [diff === 0 ? t("Nothing to pay") : diff > 0 ? (credit ? t("Added to the open amount") : t("Customer pays")) : credit ? t("Taken off the open amount") : t("Give back"), cash(Math.abs(diff), currency), true],
          ]}
        />
      )}
      <div className="flex gap-3">
        <ChoiceField
          label={diff !== null && diff < 0 && !credit ? t("Given back by") : t("Paid by")}
          value={credit ? t("Pay later") : METHODS.find((item) => item.method === method)!.label}
          width={240}
          choices={[
            ...(sale.person === null ? [] : [{ label: t("Pay later"), hint: t("The customer owes more or less"), on: credit, pick: () => setCredit(true) }]),
            ...METHODS.map((item) => ({ label: item.label, on: !credit && item.method === method, pick: () => (setCredit(false), setMethod(item.method)) })),
          ]}
        />
        <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      </div>
    </CheckedForm>
  );
}
