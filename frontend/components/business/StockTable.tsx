"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import {
  freeOf, groupTitle, hasThaans, heldLines, looseOf, rateRange, sum, thaanOf, type StockGroup, type StockPart, type StockParts,
} from "@/lib/businessStock";
import { amount, cash, type Product } from "@/lib/businessWork";
import { BOX } from "./parts";
import { Dot } from "./variantParts";

/** What is in the shop: one row for each colour, and behind the arrow every purchase rate with its thaans. */

export const THAANS = "grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2 max-lg:grid-cols-3";
export const THAAN = "block min-w-0 rounded-[10px] border border-input-line bg-card-strip px-2.5 py-2 text-left";

/** thaan 1, thaan 2 ... go on over all purchase rates of one colour */
export const startOf = (groups: readonly StockGroup[], at: number) => groups.slice(0, at).reduce((all, group) => all + group.thaans.length, 0);

function Groups({ product, part, currency }: { product: Product; part: StockPart; currency: string }) {
  const unit = product.base_unit;
  const cloth = hasThaans(product, part);
  const held = heldLines(part, unit);
  return (
    <div className="flex flex-col gap-3 border-t border-card-line bg-side-foot py-2.5 pl-10 pr-[17px] max-lg:pl-[34px] max-lg:pr-3">
      {part.groups.map((group, at) => {
        const loose = looseOf(group);
        return (
          <div key={at}>
            <p className="flex justify-between gap-3 pb-2 text-[14px] text-text-secondary">
              <span>{groupTitle(part.groups, at, currency)}</span>
              <span className="font-semibold text-text">{group.thaans.length > 0 ? t`${group.thaans.length} thaan` : `${amount(group.qty)} ${unit}`}</span>
            </p>
            {group.thaans.length > 0 && (
              <ul className={THAANS}>
                {group.thaans.map((thaan, index) => (
                  <li key={thaan.id} className={THAAN}>
                    <span className="block text-[12px] text-text-secondary">{t("Thaan")}{" "}{startOf(part.groups, at) + index + 1}</span>
                    <span className="block font-semibold tabular-nums">{amount(thaan.gaz)} {unit}</span>
                    {(thaan.given_id !== null || thaan.place !== null) && (
                      <span className="block text-[12px] text-text-secondary [overflow-wrap:anywhere]">{thaan.given_id !== null ? t`With ${thaan.given ?? t("another shop")}` : t`In ${thaan.place}`}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {cloth && loose > 0 && <p className="pt-1.5 text-[13px] text-text-secondary">{group.thaans.length > 0 ? t`${amount(loose)} ${unit} not divided into thaans yet` : t("Not divided into thaans yet")}</p>}
          </div>
        );
      })}
      {part.groups.length === 0 && <p className="text-[14px] text-text-secondary">{t("Nothing is in stock.")}</p>}
      {held.length > 0 && (
        <dl className="flex flex-col gap-1.5 border-t border-row-line pt-2.5 text-[14px]">
          {[...held, [t("Free to sell"), `${amount(freeOf(product, part))} ${unit}`] as [string, string]].map(([label, value], index) => (
            <div key={index} className="flex justify-between gap-4">
              <dt className="min-w-0 text-text-secondary [overflow-wrap:anywhere]">{label}</dt>
              <dd className="shrink-0 font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Only a row with something behind it has an arrow: mugs of one rate have nothing more to show. */
const opens = (product: Product, part: StockPart | undefined) => part !== undefined && (hasThaans(product, part) || part.groups.length > 1 || part.held > 0);

export function StockTable({ rows, parts, head, nameOf, total, currency }: {
  rows: readonly Product[];
  parts: StockParts | null;
  /** the word above the names: Colour, Product */
  head: string;
  nameOf: (product: Product) => string;
  total: boolean;
  currency: string;
}) {
  const [open, setOpen] = useState<readonly string[]>([]);
  const rates = rows.map((row) => rateRange(row, parts?.[row.id], currency));
  const seesRates = rates.some((rate) => rate !== null);
  const columns = seesRates ? "grid-cols-[1fr_1fr_1.35fr_18px] max-lg:grid-cols-[minmax(0,1.3fr)_minmax(0,.8fr)_minmax(0,1.05fr)_18px]" : "grid-cols-[1.4fr_1fr_18px]";
  const line = `grid w-full items-center gap-2 px-[17px] text-left max-lg:px-3 ${columns}`;
  const unit = rows[0]?.base_unit ?? "";
  return (
    <div role="group" aria-label={t("Stock")} className={`${BOX} shrink-0`}>
      <div className={`${line} h-11 bg-card-strip text-[13px] text-text-secondary`}>
        <span>{head}</span>
        <span className="text-right">{t("Stock")}</span>
        {seesRates && <span className="whitespace-nowrap text-right">{t("Purchase rate")}</span>}
      </div>
      {rows.map((row, at) => {
        const part = parts?.[row.id];
        const more = opens(row, part);
        const isOpen = more && open.includes(row.id);
        const cells = (
          <>
            <span className="flex min-w-0 items-center gap-2 font-semibold">
              <Dot colour={row.colour} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{nameOf(row)}</span>
            </span>
            <span className={`text-right font-semibold tabular-nums ${row.stock <= 0 ? "text-bad" : ""}`}>{amount(row.stock)} {row.base_unit}</span>
            {seesRates && <span className="text-right font-semibold tabular-nums">{rates[at] ?? "—"}</span>}
            <span className="flex justify-end text-text-secondary">{more && <Icon name="chevronDown" size={16} className={isOpen ? "rotate-180" : ""} />}</span>
          </>
        );
        const look = `${line} min-h-[48px] py-2 text-[15px]`;
        return (
          <div key={row.id} className="border-t border-card-line">
            {more ? (
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen((now) => (now.includes(row.id) ? now.filter((id) => id !== row.id) : [...now, row.id]))} className={`${look} ui-focus !-outline-offset-2 hover:bg-card-strip`}>
                {cells}
              </button>
            ) : (
              <div className={look}>{cells}</div>
            )}
            {isOpen && <Groups product={row} part={part!} currency={currency} />}
          </div>
        );
      })}
      {total && (
        <div className={`${line} min-h-[48px] border-t border-card-line bg-card-strip py-2 text-[15px] font-semibold`}>
          <span>{t("Total stock")}</span>
          <span className="text-right tabular-nums">{amount(sum(rows.map((row) => row.stock)))} {unit}</span>
          {seesRates && <span />}
          <span />
        </div>
      )}
    </div>
  );
}

type Rated = Pick<Product, "base_unit" | "units"> & { retail: number | null; wholesale: number | null };
/** What the shop asks for it: for one gaz, and small below for one thaan. */
export function RateBox({ product, others = [], currency }: {
  product: Rated;
  /** sizes with another rate */
  others?: readonly { size: string; retail: number | null; wholesale: number | null }[];
  currency: string;
}) {
  const { base_unit: unit } = product;
  const thaan = thaanOf(product);
  const row = (label: string, which: "retail" | "wholesale") => {
    const rate = product[which];
    return (
      <div key={which} className="flex justify-between gap-4 border-t border-card-line px-[17px] py-3 first:border-t-0 max-lg:px-3">
        <dt className="text-[15px] text-text-secondary">{label}</dt>
        <dd className="text-right tabular-nums">
          <span className="block text-[15px] font-semibold">{rate === null ? "—" : t`1 ${unit}: ${cash(rate, currency)}`}</span>
          {rate !== null && thaan !== null && <span className="mt-0.5 block text-[13px] text-text-secondary">{t("1 thaan:")}{" "}{cash(rate * thaan.contains, currency)}</span>}
          {others.map((other) => other[which] !== null && <span key={other.size} className="mt-0.5 block text-[13px] text-text-secondary">{other.size}: {cash(other[which], currency)}</span>)}
        </dd>
      </div>
    );
  };
  return <dl className={`${BOX} shrink-0`}>{[row(t("Retail rate"), "retail"), row(t("Wholesale rate"), "wholesale")]}</dl>;
}
