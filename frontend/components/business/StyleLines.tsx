"use client";

import { useState, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { across, baseUnit, cellKey, coloursOf, joined, ownWord, stockOf, styleText, type Goods, type Style } from "@/lib/businessStyles";
import { amount, cash, typedNumber, type Unit } from "@/lib/businessWork";
import { Named } from "./DataView";
import { SmallBox } from "./StyleForms";
import { BOX, GHOST_BTN } from "./parts";
import { Dot, OwnField, VariantGrid } from "./variantParts";

/** One product inside a sale, an order, a price offer or a supplier bill, when it has sizes and colours. */

const SMALL = "ui-focus flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[9px] border border-input-line bg-input px-3 text-left max-lg:h-11";

/** The head of a box: name, a small line, a cross. */
export function LineBox({ name, colours, sub, onRemove, children }: { name: string; colours?: readonly string[]; sub: ReactNode; onRemove: () => void; children?: ReactNode }) {
  return (
    <fieldset className={`${BOX} min-w-0 shrink-0`}>
      <legend className="sr-only">{name}</legend>
      <div className="flex items-start gap-3 px-4 pb-2.5 pt-3.5">
        <p className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
          <Named name={name} colours={colours} />
          <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">{sub}</span>
        </p>
        <button type="button" aria-label={`Remove ${name}`} onClick={onRemove} className="ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text">
          <Icon name="close" size={17} />
        </button>
      </div>
      {children}
    </fieldset>
  );
}

/** A small list inside a line; with dots for colours. */
export function SmallMenu({ label, value, words, dots = false, own, className = "flex-1", onPick }: {
  label: string;
  value: string | null;
  words: readonly { word: string; hint?: string }[];
  dots?: boolean;
  /** opens a field for an own word */
  own?: () => void;
  className?: string;
  onPick: (word: string) => void;
}) {
  return (
    <span className={`block min-w-0 ${className}`}>
      <PopMenu
        label={`${label}: ${value ?? "choose"}`}
        align="start"
        width={210}
        maxHeight={300}
        triggerClassName={SMALL}
        items={[
          ...words.map(({ word, hint }) => ({ label: word, hint, icon: dots ? <Dot colour={word} /> : undefined, checked: word === value, onSelect: () => onPick(word) })),
          ...(own === undefined ? [] : [{ label: "Write your own", icon: <Icon name="pencil" size={15} />, onSelect: own }]),
        ]}
      >
        <span className={`flex min-w-0 items-center gap-2 ${value === null ? "text-text-secondary" : ""}`}>
          {dots && value !== null && <Dot colour={value} />}
          <span className="truncate">{value ?? label}</span>
        </span>
        <Icon name="chevronDown" size={15} className="shrink-0 text-text-secondary" />
      </PopMenu>
    </span>
  );
}

/** gaz, metre, thaan side by side; more than three units are a list. */
export function UnitSeg({ units, value, onPick }: { units: readonly Unit[]; value: string; onPick: (unit: string) => void }) {
  if (units.length < 2) return null;
  if (units.length > 3) return <SmallMenu label="Unit" value={value} words={units.map((unit) => ({ word: unit.name }))} className="w-[120px] shrink-0" onPick={onPick} />;
  return (
    <span role="radiogroup" aria-label="Unit" className={`flex h-10 shrink-0 rounded-[9px] border border-input-line bg-input p-[3px] max-lg:h-11 max-lg:w-full ${units.length === 3 ? "w-[210px]" : "w-[150px]"}`}>
      {units.map(({ name }) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={name === value}
          onClick={() => onPick(name)}
          className={`ui-focus flex min-w-0 flex-1 items-center justify-center rounded-[6px] px-2 ${name === value ? "bg-sel font-semibold" : "text-text-secondary hover:text-text"}`}
        >
          <span className="truncate">{name}</span>
        </button>
      ))}
    </span>
  );
}

const number = (text: string) => {
  const value = typedNumber(text);
  return value === null || Number.isNaN(value) ? 0 : value;
};
export const stockMap = (style: Pick<Style, "rows">): ReadonlyMap<string, number> => new Map(style.rows.map((row) => [cellKey(row.colour, row.size), row.stock]));

/** Sizes across, colours down: how many of each go out. prices: of one piece, for every row. */
export function SizedLine({ style, cells, price, prices, currency, noPrice = false, onChange, onRemove }: {
  /** the goods are not sold, only given */
  noPrice?: boolean;
  style: Style;
  cells: Readonly<Record<string, string>>;
  /** typed by the person, for every size */
  price: string;
  prices: ReadonlyMap<string, number | null>;
  currency: string;
  onChange: (next: { cells?: Record<string, string>; price?: string }) => void;
  onRemove: () => void;
}) {
  const [other, setOther] = useState(price !== "");
  const unit = baseUnit(style);
  const own = typedNumber(price);
  const taken = style.rows.map((row) => ({ qty: number(cells[cellKey(row.colour, row.size)] ?? ""), price: own ?? prices.get(row.id) ?? null })).filter((row) => row.qty > 0);
  const count = Math.round(taken.reduce((sum, row) => sum + row.qty, 0) * 1000) / 1000;
  const each = [...new Set((taken.length > 0 ? taken : style.rows.map((row) => ({ price: own ?? prices.get(row.id) ?? null }))).map((row) => row.price))];
  const priced =
    each.length === 1 && each[0] !== null && !Number.isNaN(each[0])
      ? `${cash(each[0]!, currency)} each`
      : taken.length > 0 && each.every((value) => value !== null && !Number.isNaN(value))
        ? cash(taken.reduce((sum, row) => sum + row.qty * row.price!, 0), currency)
        : null;
  return (
    <LineBox name={style.name} colours={style.colours} sub={[count > 0 ? `${amount(count)} ${unit}` : `${amount(stockOf(style))} ${unit} in stock`, noPrice ? null : priced ?? (each.includes(null) ? "write a price" : null)].filter((part) => part !== null).join(", ")} onRemove={onRemove}>
      <div className="[&>div]:rounded-none [&>div]:border-x-0 [&>div]:border-b-0">
        <VariantGrid mode="sell" sizes={style.sizes} colours={style.colours} stock={stockMap(style)} cells={cells} numbers={number} onChange={(key, text) => onChange({ cells: { ...cells, [key]: text } })} />
      </div>
      {!noPrice && <div className="flex items-center gap-3 border-t border-row-line px-4 py-2.5">
        {other ? (
          <>
            <span className="min-w-0 flex-1 text-text-secondary">Price for 1 {unit}</span>
            <SmallBox label={`Price for 1 ${unit}`} value={price} after={currency} onChange={(text) => onChange({ price: text })} />
          </>
        ) : (
          <button type="button" onClick={() => setOther(true)} className="ui-focus rounded text-text-secondary hover:text-text">
            Give another price
          </button>
        )}
      </div>}
    </LineBox>
  );
}

/** Cloth, and what has only colours: colour, how much, price and unit in one row. */
export function ColourLine({ style, colour, qty, unit, units, price, saved, currency, noPrice = false, onChange, onRemove }: {
  /** the goods are not sold, only given */
  noPrice?: boolean;
  style: Style;
  /** null until the person picks one */
  colour: string | null;
  qty: string;
  unit: string;
  units: readonly Unit[];
  price: string;
  saved: number | null;
  currency: string;
  onChange: (next: { colour?: string; qty?: string; unit?: string; price?: string }) => void;
  onRemove: () => void;
}) {
  const base = baseUnit(style);
  const row = style.rows.find((item) => item.colour === colour);
  return (
    <LineBox name={style.name} colours={style.colours} sub={colour === null || row === undefined ? styleText(style) : `${amount(row.stock)} ${base} of ${colour} in stock${row.with_others === undefined ? "" : `, ${amount(row.with_others)} with other shops`}`} onRemove={onRemove}>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5">
        <SmallMenu
          label="Colour"
          dots
          value={colour}
          className="min-w-[130px] flex-1"
          words={style.colours.flatMap((word) => {
            const there = style.rows.find((item) => item.colour === word);
            return there === undefined ? [] : [{ word, hint: there.stock <= 0 ? "Out" : `${amount(there.stock)} ${base}` }];
          })}
          onPick={(word) => onChange({ colour: word })}
        />
        <SmallBox label="How many" value={qty} after={units.length > 1 ? undefined : unit} className="w-[92px] max-lg:w-auto max-lg:min-w-[84px] max-lg:flex-1" onChange={(text) => onChange({ qty: text })} />
        {!noPrice && <SmallBox label={`Price per ${unit}`} value={price} placeholder={saved === null ? undefined : amount(saved)} after={currency} className="w-[130px] max-lg:w-auto max-lg:min-w-[120px] max-lg:flex-1" onChange={(text) => onChange({ price: text })} />}
        <UnitSeg units={units} value={unit} onPick={(next) => onChange({ unit: next })} />
      </div>
    </LineBox>
  );
}

/** "Add product" opens the search, so the form stays short. */
export function AddMore({ first, children, label = "Add product", beside }: { first: boolean; children: (close: () => void) => ReactNode; label?: string; beside?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (first || open) return <>{children(() => setOpen(false))}</>;
  return (
    <div className="flex shrink-0 gap-3">
      <button type="button" onClick={() => setOpen(true)} className={`${GHOST_BTN} min-w-0 flex-1`}>
        <Icon name="plus" size={16} /> {label}
      </button>
      {beside}
    </div>
  );
}

export const goodsRow = (item: Goods, right: number | null) => ({
  key: item.id,
  title: item.name,
  colours: coloursOf(item),
  sub: "rows" in item ? `${styleText(item)}, ${amount(stockOf(item))} ${baseUnit(item)} in stock` : `${amount(item.stock)} ${item.base_unit} in stock`,
  right: right === null ? "" : amount(right),
});

/** What came in: a grid that can get more colours and sizes. */
export function CameGrid({ sizes, colours, cells, own, onChange }: {
  /** fields for a colour or size that is not there yet */
  own: boolean;
  sizes: readonly string[];
  colours: readonly string[];
  cells: Readonly<Record<string, string>>;
  onChange: (next: { sizes?: string[]; colours?: string[]; cells?: Record<string, string> }) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <VariantGrid mode="edit" only="Came" sizes={sizes} colours={colours} cells={cells} numbers={number} onChange={(key, text) => onChange({ cells: { ...cells, [key]: text } })} />
      {own && <div className="flex flex-wrap gap-2">
        {across(colours)[0] !== null && <OwnField label="Write a colour" maxLength={24} onAdd={(word) => onChange({ colours: joined(colours, [ownWord(word, colours)]) })} />}
        {across(sizes)[0] !== null && <OwnField label="Write a size" maxLength={12} onAdd={(word) => onChange({ sizes: joined(sizes, [ownWord(word, sizes)]) })} />}
      </div>}
    </div>
  );
}

/** One row for every line of a bill that can come back. */
export function BackRows({ items, sold = "sold", typed, onType, currency }: {
  items: readonly { product_id: string; name: string; unit: string; left: number; price: number | null }[];
  typed: Readonly<Record<string, string>>;
  onType: (id: string, text: string) => void;
  currency: string;
  sold?: string;
}) {
  return (
    <div className={`${BOX} shrink-0`}>
      {items.map(({ product_id, name, unit, left, price }) => (
        <div key={product_id} className="flex items-center gap-3 border-t border-row-line px-4 py-2.5 first:border-t-0">
          <p className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
            <span className="inline-flex max-w-full items-center gap-2">
              <Named name={name} />
            </span>
            <span className="block text-[12.5px] font-normal text-text-secondary">
              {amount(left)} {unit === "piece" ? "" : `${unit} `}{price === null ? sold === "sold" ? "can come back" : "can go back" : `${sold} for ${cash(price, currency)} each`}
            </span>
          </p>
          <SmallBox label={`${name}, how many`} value={typed[product_id] ?? ""} placeholder="0" after={unit === "piece" ? undefined : unit} className="w-[104px]" onChange={(text) => onType(product_id, text)} />
        </div>
      ))}
    </div>
  );
}
