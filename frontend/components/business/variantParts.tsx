"use client";

import { useId, useState, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { across, cellKey, holds, ownWord, same } from "@/lib/businessStyles";
import { hueOf } from "@/lib/businessColours";
import { amount } from "@/lib/businessWork";
import { BOX } from "./parts";
import { FIELD, LABEL } from "./SetupFields";

/** Pieces for sizes and colours: chips, "pick or write", and the one grid of all screens. */

/** Only a known colour has a dot. */
export function Dot({ colour }: { colour: string | null | undefined }) {
  const hue = hueOf(colour);
  if (hue === undefined) return null;
  return <span aria-hidden="true" className="inline-block size-[13px] shrink-0 rounded-full border border-outline" style={{ background: hue }} />;
}

const CHIP = "ui-focus inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[9px] px-3 max-lg:h-[40px] max-lg:rounded-[20px] max-lg:px-3.5";
export function Chip({ on, dot, x = false, label, onClick, children }: { on: boolean; dot?: string; x?: boolean; label?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} onClick={onClick} className={`${CHIP} ${on ? "bg-sel font-medium" : "border border-input-line text-text-secondary hover:text-text"}`}>
      {dot !== undefined && <Dot colour={dot} />}
      {children}
      {x && <Icon name="close" size={13} className="ml-0.5 text-text-secondary" />}
    </button>
  );
}

/** "Write a colour": Enter, a comma or Add takes the word. */
export function OwnField({ label, maxLength, onAdd }: { label: string; maxLength: number; onAdd: (word: string) => void }) {
  const [text, setText] = useState("");
  const add = (value: string) => {
    if (value.replace(/[,\s]+/g, "") !== "") onAdd(value);
    setText("");
  };
  return (
    <span className="inline-flex h-[34px] min-w-[150px] flex-1 items-center gap-1.5 rounded-[9px] border border-input-line bg-input px-3 text-text-secondary focus-within:border-outline max-lg:h-[40px] max-lg:rounded-[14px]">
      <Icon name="pencil" size={14} className="shrink-0" />
      <input
        data-own
        aria-label={label}
        placeholder={label}
        value={text}
        maxLength={maxLength}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => (event.target.value.includes(",") ? add(event.target.value) : setText(event.target.value))}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          add(text);
        }}
        className="h-full w-full min-w-0 bg-transparent text-text outline-none placeholder:text-text-secondary"
      />
      {text.trim() !== "" && (
        <button type="button" onClick={() => add(text)} className="ui-focus shrink-0 rounded font-medium text-text">
          Add
        </button>
      )}
    </span>
  );
}

/** A word that was written but not taken yet; the form asks for it before saving. */
export function halfWritten(form: HTMLFormElement): string | null {
  const field = [...form.querySelectorAll<HTMLInputElement>("input[data-own]")].find((item) => item.value.trim() !== "");
  if (field === undefined) return null;
  field.focus();
  return `Press Add beside "${field.value.trim()}", or remove it.`;
}

/** Chosen words with an x, then the others, then a field for an own word. */
export function WordChips({ title, words, chosen, own, maxLength, dots = false, onChange }: {
  title: string;
  /** ready to tap */
  words: readonly string[];
  chosen: readonly string[];
  own: string;
  maxLength: number;
  dots?: boolean;
  onChange: (chosen: string[]) => void;
}) {
  return (
    <div role="group" aria-label={title}>
      <p className="mb-1.5 font-medium">{title}</p>
      <div className="flex flex-wrap gap-2">
        {chosen.map((word) => (
          <Chip key={word} on x dot={dots ? word : undefined} label={`Remove ${word}`} onClick={() => onChange(chosen.filter((item) => item !== word))}>
            {word}
          </Chip>
        ))}
        {words.filter((word) => !holds(chosen, word)).map((word) => (
          <Chip key={word} on={false} dot={dots ? word : undefined} onClick={() => onChange([...chosen, word])}>
            {word}
          </Chip>
        ))}
        <OwnField
          label={own}
          maxLength={maxLength}
          onAdd={(typed) => {
            const word = ownWord(typed, words);
            if (!holds(chosen, word)) onChange([...chosen, word]);
          }}
        />
      </div>
    </div>
  );
}

/** Two or three choices side by side. */
export function Seg<K extends string>({ label, items, value, onPick, className = "" }: { label: string; items: readonly { key: K; label: string }[]; value: K; onPick: (key: K) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-[11px] border border-input-line bg-input p-[3px] max-lg:rounded-[14px] ${className}`}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          aria-checked={item.key === value}
          onClick={() => onPick(item.key)}
          className={`ui-focus flex h-9 flex-1 items-center justify-center whitespace-nowrap rounded-[8px] px-2 text-center max-lg:h-[42px] max-lg:rounded-[11px] max-lg:text-[14.5px] ${item.key === value ? "bg-sel font-semibold" : "text-text-secondary hover:text-text"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** A list to pick from whose last row opens a field for an own word. */
export function PickField({ label, value, words, maxLength, dots = false, first, onChange }: {
  label: string;
  value: string;
  words: readonly string[];
  maxLength: number;
  dots?: boolean;
  /** a row above the words that empties the field, like "Any colour" */
  first?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [writing, setWriting] = useState(false);
  const list = words.length > 0;
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={writing || !list ? id : undefined} className={LABEL}>
        {label}
      </label>
      {writing || !list ? (
        <span className="relative block">
          <input
            id={id}
            className={`${FIELD} ${list ? "!pr-11" : ""}`}
            value={value}
            maxLength={maxLength}
            autoComplete="off"
            autoFocus={writing}
            onChange={(event) => onChange(event.target.value)}
          />
          {list && (
            <button type="button" aria-label={`Show the list, ${label}`} onClick={() => setWriting(false)} className="ui-focus absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-text-secondary hover:text-text">
              <Icon name="chevronDown" size={16} />
            </button>
          )}
        </span>
      ) : (
        <PopMenu
          label={`${label}: ${value || first || "choose"}`}
          align="start"
          width={240}
          maxHeight={320}
          triggerClassName={`${FIELD} flex items-center justify-between gap-2 !py-0 text-left`}
          items={[
            ...(first === undefined ? [] : [{ label: first, checked: value === "", onSelect: () => onChange("") }]),
            ...words.map((word) => ({ label: word, icon: dots ? <Dot colour={word} /> : undefined, checked: same(word, value), onSelect: () => onChange(word) })),
            { label: "Write your own", icon: <Icon name="pencil" size={15} />, onSelect: () => setWriting(true) },
          ]}
        >
          <span className={`flex min-w-0 items-center gap-2 ${value === "" ? "text-text-secondary" : ""}`}>
            {dots && <Dot colour={value} />}
            <span className="truncate">{value || first || "Choose"}</span>
          </span>
          <Icon name="chevronDown" size={16} className="shrink-0 text-text-secondary" />
        </PopMenu>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the grid

type GridProps = {
  sizes: readonly string[];
  colours: readonly string[];
  /** what is in the shop, by cellKey; a missing one never came in */
  stock?: ReadonlyMap<string, number>;
  /** the head of the one column of a product without sizes */
  only?: string;
} & (
  /** prices: the buy price of each size and colour, null while it is not known; only when the server sent it */
  | { mode: "read"; prices?: ReadonlyMap<string, number | null> }
  /** below every box what is there: "6 left" */
  | { mode: "edit" | "sell"; cells: Readonly<Record<string, string>>; onChange: (key: string, text: string) => void; numbers: (text: string) => number }
);

/** The buy price beside the stock. */
const COST = "w-[34%] py-2 pl-1 pr-4 text-right tabular-nums";
const HEAD = "border-b border-card-line bg-card-strip";
/** Colours down, sizes across. It slides inside its box, the colours stay. */
export function VariantGrid(props: GridProps) {
  const { sizes, colours, stock, mode, only = "Stock" } = props;
  const columns = across(sizes);
  const total = mode !== "sell";
  // one column is its own total
  const sums = total && columns.length > 1;
  const value = (colour: string | null, size: string | null) =>
    props.mode === "read" ? (stock?.get(cellKey(colour, size)) ?? 0) : props.numbers(props.cells[cellKey(colour, size)] ?? "");
  const sum = (list: readonly (string | null)[], of: readonly (string | null)[]) =>
    amount(Math.round(list.reduce((all, colour) => all + of.reduce((part, size) => part + value(colour, size), 0), 0) * 1000) / 1000);
  const rows = across(colours);
  const prices = props.mode === "read" ? props.prices : undefined;
  // beside the stock while there is one column, below it while there is one row; both together have a table of their own
  const beside = prices !== undefined && columns.length === 1;
  const below = prices !== undefined && !beside && rows.length === 1;
  const price = (colour: string | null, size: string | null) => amount(prices?.get(cellKey(colour, size)));
  const first = "sticky left-0 z-[1] w-[112px] max-lg:w-[98px]";
  const last = "w-[62px] pr-3 text-right tabular-nums max-lg:w-[54px]";
  return (
    <div className={`${BOX} shrink-0`}>
      <div className="chat-scrollbar overflow-x-auto overscroll-x-contain">
        <table className="w-full table-fixed border-collapse" style={{ minWidth: 152 + columns.length * 52 + (beside ? 60 : 0) }}>
          <thead>
            <tr className={`h-9 text-[12.5px] text-text-secondary max-lg:text-[13.5px] ${HEAD}`}>
              <th scope="col" className={`${first} bg-card-strip pl-4 text-left max-lg:pl-3 font-medium`}>{colours.length === 0 ? "" : "Colour"}</th>
              {columns.map((size) => (
                <th key={size ?? ""} scope="col" className="truncate px-1 text-center font-medium">{size ?? only}</th>
              ))}
              {beside && <th scope="col" className={`${COST} font-medium`}>Buy price</th>}
              {sums && <th scope="col" className={`${last} font-medium`}>Total</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((colour) => (
              <tr key={colour ?? ""} className="border-t border-row-line first:border-t-0">
                <th scope="row" className={`${first} bg-card py-2 pl-4 pr-1 text-left max-lg:pl-3 font-medium`}>
                  <span className="flex items-center gap-2 max-lg:gap-1.5">
                    <Dot colour={colour} />
                    <span className="truncate" title={colour ?? undefined}>{colour ?? (mode === "sell" ? "Amount" : only)}</span>
                  </span>
                </th>
                {columns.map((size) => {
                  const key = cellKey(colour, size);
                  const there = stock?.get(key);
                  const name = [colour, size].filter((part) => part !== null).join(" ");
                  if (stock !== undefined && there === undefined) return <td key={key} className="px-1.5 py-2 text-center text-text-secondary">—</td>;
                  if (props.mode === "read") {
                    return <td key={key} className={`px-1.5 py-2 text-center tabular-nums ${there === 0 ? "font-semibold text-bad" : ""}`}>{amount(there)}</td>;
                  }
                  const text = props.cells[key] ?? "";
                  const marked = mode === "sell" && props.numbers(text) > 0;
                  return (
                    <td key={key} className="px-1 py-1.5 text-center align-top">
                      <input
                        aria-label={name}
                        value={text}
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={9}
                        onChange={(event) => props.onChange(key, event.target.value)}
                        className={`mx-auto block h-9 w-full rounded-[9px] border text-center tabular-nums outline-none focus:border-outline max-lg:h-11 max-lg:text-[16px] ${marked ? "border-btn bg-sel font-semibold" : "border-input-line bg-input"}`}
                      />
                      {there !== undefined && (
                        <span className={`mt-1 block truncate text-[11.5px] ${there <= 0 ? "text-bad" : "text-text-secondary"}`}>{there <= 0 ? "Out" : `${amount(there)} left`}</span>
                      )}
                    </td>
                  );
                })}
                {beside && <td className={COST}>{price(colour, columns[0])}</td>}
                {sums && <td className={`${last} align-middle font-medium`}>{sum([colour], columns)}</td>}
              </tr>
            ))}
            {below && (
              <tr className="border-t border-row-line">
                <th scope="row" className={`${first} bg-card py-2 pl-4 pr-1 text-left max-lg:pl-3 font-medium`}>Buy price</th>
                {columns.map((size) => (
                  <td key={size ?? ""} className="px-0.5 py-2 text-center tabular-nums">{price(rows[0], size)}</td>
                ))}
                {sums && <td />}
              </tr>
            )}
            {total && rows.length > 1 && (
              <tr className="border-t border-card-line bg-card-strip text-text-secondary">
                <th scope="row" className={`${first} bg-card-strip py-2 pl-4 text-left max-lg:pl-3 font-medium`}>Total</th>
                {columns.map((size) => (
                  <td key={size ?? ""} className={`px-1.5 py-2 text-center tabular-nums ${sums ? "" : "font-semibold text-text"}`}>{sum(rows, [size])}</td>
                ))}
                {beside && <td />}
                {sums && <td className={`${last} font-semibold text-text`}>{sum(rows, columns)}</td>}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The buy prices of a product in sizes and colours, when they are not all the same. */
export function PriceGrid({ sizes, colours, prices }: { sizes: readonly string[]; colours: readonly string[]; prices: ReadonlyMap<string, number | null> }) {
  return (
    <div className={`${BOX} shrink-0`}>
      <p className={`px-4 py-2 text-[13px] font-medium max-lg:px-3 max-lg:text-[14px] ${HEAD}`}>Buy price</p>
      <div className="chat-scrollbar overflow-x-auto overscroll-x-contain">
        <table aria-label="Buy price" className="w-full table-fixed border-collapse" style={{ minWidth: 112 + sizes.length * 60 }}>
          <thead>
            <tr className={`h-9 text-[12.5px] text-text-secondary max-lg:text-[13.5px] ${HEAD}`}>
              <th scope="col" className="sticky left-0 z-[1] w-[112px] bg-card-strip pl-4 text-left font-medium max-lg:w-[98px] max-lg:pl-3">Colour</th>
              {sizes.map((size) => <th key={size} scope="col" className="truncate px-1 text-center font-medium">{size}</th>)}
            </tr>
          </thead>
          <tbody>
            {colours.map((colour) => (
              <tr key={colour} className="border-t border-row-line first:border-t-0">
                <th scope="row" className="sticky left-0 z-[1] bg-card py-2 pl-4 pr-1 text-left font-medium max-lg:pl-3">
                  <span className="flex items-center gap-2 max-lg:gap-1.5">
                    <Dot colour={colour} />
                    <span className="truncate" title={colour}>{colour}</span>
                  </span>
                </th>
                {sizes.map((size) => {
                  const price = prices.get(cellKey(colour, size));
                  return <td key={size} className={`px-0.5 py-2 text-center tabular-nums ${price === undefined ? "text-text-secondary" : ""}`}>{amount(price)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Category    Clothes": the lines of a sum box. */
export function Lines({ rows }: { rows: readonly (readonly [label: string, value: ReactNode, bold?: boolean])[] }) {
  return (
    <div className={`${BOX} shrink-0 px-[17px] py-3.5`}>
      <dl className="flex flex-col gap-1.5 leading-[1.4]">
        {rows.map(([label, value, bold]) => (
          <div key={label} className={`flex justify-between gap-5 ${bold ? "font-semibold" : ""}`}>
            <dt className={bold ? "" : "shrink-0 text-text-secondary"}>{label}</dt>
            <dd className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
