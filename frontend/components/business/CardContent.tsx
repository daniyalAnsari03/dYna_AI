import type { ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import { PART } from "@/lib/businessSales";
import { hueOf } from "@/lib/businessColours";
import { colourIn } from "@/lib/businessStyles";
import type { Card, Cell } from "@/lib/businessWork";
import { CellText, DataTable } from "./DataView";
import { Pill } from "./parts";

/** What will be saved: the server wrote every word and figure of it. This file only gives it its look. */

const EDGE = "px-[17px] max-lg:px-4";
const LINE = `flex items-center gap-3 border-t border-row-line py-2.5 leading-[1.4] first:border-t-0 max-lg:text-[15px] ${EDGE}`;

/** The first one that fits; every row has a picture, so a new label of the server never looks broken. */
const PICTURES: readonly [RegExp, IconName][] = [
  [/^(day|month|taken on|paid on|given on|wanted on|expires|promised)/i, "calendar"],
  [/^(note|reason)/i, "pencil"],
  [/^category/i, "bookmark"],
  [/^(balance of|udhaar|old udhaar|we have to pay|old money)/i, "sale"],
  [/customer|^(name|for|who|attendance|absent|not here|phone)\b/i, "users"],
  [/price|retail|wholesale|discount|special/i, "tag"],
  [/^(paid|amount|money|to pay|cash|salary|bonus|advance|value|profit|the customer gets|before|delivery|tax|gst|balance|expense|total)/i, "cash"],
  [/^(from sale|from purchase|sale|purchase|order|bill)/i, "file"],
  [/^(shop|in |from$|to$)/i, "shop"],
];
export const pictureOf = (label: string): IconName => PICTURES.find(([words]) => words.test(label))?.[1] ?? "box";

/** Money that is still owed after this card: "Rs 20,000", but not "Rs 0" and not an advance. */
const OWED = /^(balance of|udhaar$|we have to pay)/i;
export const isOwed = (label: string, value: Cell) => {
  const text = typeof value === "string" ? value : value.to;
  return OWED.test(label) && /^[^\d-]{0,5}[\d,.]+$/.test(text) && /[1-9]/.test(text);
};

/** "1 thaan (25 gaz)" as a large and a small part */
export const inTwo = (text: string): [string, string | null] => {
  const parts = /^(.+?) \(([^()]+)\)$/.exec(text);
  return parts === null ? [text, null] : [parts[1]!, parts[2]!];
};

function Line({ label, value }: { label: string; value: Cell }) {
  return (
    <div className={LINE}>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-card-icon-bg text-card-icon">
        <Icon name={pictureOf(label)} size={16} />
      </span>
      <dt className="max-w-[50%] shrink-0 text-text-secondary [overflow-wrap:anywhere]">{label}</dt>
      <dd className={`ml-auto min-w-0 text-right font-medium tabular-nums [overflow-wrap:anywhere] ${isOwed(label, value) ? "text-bad" : ""}`}>
        <CellText value={value} />
      </dd>
    </div>
  );
}

type Table = NonNullable<Card["table"]>;
/** One product stands large in its own box; its other figures become lines. More products stay a table. */
export function oneProduct(table: Table | null): { name: string; what: string; figure: string; rest: { label: string; value: Cell }[] } | null {
  if (table === null || table.more > 0 || table.rows.length !== 1 || table.columns[0]?.label !== "Product") return null;
  const row = table.rows[0]!;
  const at = table.columns.findIndex((column) => column.number);
  const [name, figure] = [row[0], row[at]];
  if (at < 1 || typeof name !== "string" || name.startsWith(PART) || typeof figure !== "string") return null;
  return { name, what: table.columns[at]!.label, figure, rest: table.columns.flatMap((column, index) => (index === 0 || index === at ? [] : [{ label: column.label, value: row[index]! }])) };
}

function ProductBox({ name, what, figure }: { name: string; what: string; figure: string }) {
  const [title, ...kind] = name.split(", ");
  const [large, small] = inTwo(figure);
  const hue = hueOf(colourIn(name));
  return (
    <div className="mx-3 mb-1.5 flex items-center gap-3 rounded-[13px] bg-tile px-3.5 py-3">
      {hue === undefined ? (
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-card-icon-bg text-card-icon">
          {kind.length > 0 ? <span className="font-semibold">{kind[0]!.slice(0, 1).toUpperCase()}</span> : <Icon name="box" size={18} />}
        </span>
      ) : (
        <span aria-hidden="true" className="size-9 shrink-0 rounded-[10px] border border-outline" style={{ background: hue }} />
      )}
      <p className="min-w-0 flex-1 leading-[1.35]">
        <span className="block font-semibold [overflow-wrap:anywhere]">{title}</span>
        {kind.length > 0 && <span className="block text-[13px] text-text-secondary [overflow-wrap:anywhere]">{kind.join(", ")}</span>}
      </p>
      <p className="max-w-[55%] text-right leading-[1.35] tabular-nums">
        <span className="block text-[18px] font-semibold">{large}</span>
        <span className="block text-[13px] text-text-secondary">{small === null ? what : `${what}: ${small}`}</span>
      </p>
    </div>
  );
}

/** The colours of one product, each with its own box; null for a table with sizes or with more to it. */
export function colourBoxes(table: Table | null): { colour: string; figure: string }[] | null {
  if (table === null || table.more > 0 || table.columns.length !== 2 || table.columns[0]?.label !== "Colour" || !table.columns[1]?.number) return null;
  const boxes = table.rows.map(([colour, figure]) => ({ colour, figure }));
  return boxes.every((box): box is { colour: string; figure: string } => typeof box.colour === "string" && typeof box.figure === "string") ? boxes : null;
}

function ColourBoxes({ boxes, what }: { boxes: { colour: string; figure: string }[]; what: string }) {
  return (
    <ul aria-label={what} className="mx-3 mb-1.5 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
      {boxes.map(({ colour, figure }) => {
        const hue = hueOf(colour);
        return (
          <li key={colour} className="flex min-w-0 items-center gap-3 rounded-[13px] bg-tile px-3 py-2.5">
            <span
              aria-hidden="true"
              className={`grid size-9 shrink-0 place-items-center rounded-[10px] font-semibold ${hue === undefined ? "bg-card-icon-bg text-card-icon" : "border border-outline"}`}
              style={hue === undefined ? undefined : { background: hue }}
            >
              {hue === undefined && colour.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 font-medium leading-[1.3] [overflow-wrap:anywhere]">{colour}</span>
            <span className="text-right leading-[1.25] tabular-nums">
              <span className="block text-[17px] font-semibold">{figure}</span>
              <span className="block text-[12.5px] text-text-secondary">{what}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** What a closed card tells at one look: the colours, the goods and the money. Only words the card already holds. */
export function shortOf(card: Card): { colours: string[]; text: string | null; figure: string | null } {
  const { table, total, lines } = card;
  const figure = total?.value ?? null;
  const colours = colourBoxes(table);
  if (colours !== null) return { colours: colours.map((box) => box.colour), text: colours.map((box) => box.colour).join(", "), figure };
  const one = oneProduct(table);
  if (one !== null) return { colours: [colourIn(one.name) ?? ""].filter(Boolean), text: `${one.name}, ${one.figure}`, figure };
  if (table !== null && table.columns[0]?.label === "Product") {
    const names = table.rows.flatMap(([name]) => (typeof name === "string" && !name.startsWith(PART) ? [name] : []));
    if (names.length > 0) return { colours: [...new Set(names.flatMap((name) => colourIn(name) ?? []))], text: names.length + table.more === 1 ? names[0]! : `${names[0]} and ${names.length + table.more - 1} more`, figure };
  }
  const first = lines[0];
  return { colours: [], text: first === undefined ? null : `${first.label}: ${typeof first.value === "string" ? first.value : first.value.to}`, figure };
}

export function ShortLine({ colours, text }: { colours: readonly string[]; text: string | null }) {
  const shown = colours.slice(0, 5);
  if (text === null) return null;
  return (
    <span className="mt-1 flex min-w-0 items-center gap-2 text-[13px] leading-[1.35] font-normal text-text-secondary">
      {shown.length > 0 && (
        <span aria-hidden="true" className="flex shrink-0 -space-x-1.5">
          {shown.map((colour) => {
            const hue = hueOf(colour);
            return (
              <span key={colour} className="grid size-[20px] place-items-center rounded-[6px] border-2 border-card bg-card-icon-bg text-[10px] font-semibold text-card-icon" style={hue === undefined ? undefined : { background: hue }}>
                {hue === undefined && colour.slice(0, 1).toUpperCase()}
              </span>
            );
          })}
        </span>
      )}
      <span className="min-w-0 [overflow-wrap:anywhere] max-lg:line-clamp-2 lg:truncate">{text}</span>
    </span>
  );
}

const Strip = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className={`flex items-center justify-between gap-5 border-t border-card-line bg-card-strip py-3 ${EDGE}`}>
    <dt className="min-w-0 [overflow-wrap:anywhere]">{label}</dt>
    <dd className="text-right text-[17px] font-semibold tabular-nums [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

/** named: false where the name already stands above */
export function CardContent({ card, named = true }: { card: Card; named?: boolean }) {
  const { name, table, total, warnings } = card;
  const one = oneProduct(table);
  const colours = colourBoxes(table);
  const boxed = one !== null || colours !== null;
  // the amount of the only product is the total: it is not written twice
  const all = [...(one?.rest ?? []).filter((line) => !(line.label === "Amount" && total !== null && line.value === total.value)), ...card.lines.filter((line) => !(line.label === "Colours" && colours !== null && line.value === colours.map((box) => box.colour).join(", ")))];
  // without a total, what stays with the other shop is the result of the card
  const end = total ?? all.find((line) => line.label.startsWith("Still with ")) ?? null;
  const lines = all.filter((line) => line !== end);
  return (
    <>
      {named && name !== null && <p className={`pb-3 text-[15px] font-medium [overflow-wrap:anywhere] ${EDGE}`}>{name}</p>}
      {one !== null && <ProductBox name={one.name} what={one.what} figure={one.figure} />}
      {colours !== null && <ColourBoxes boxes={colours} what={table!.columns[1]!.label} />}
      {!boxed && table !== null && (
        <div className="border-t border-card-line">
          <DataTable columns={table.columns} rows={table.rows} label={card.title} />
          {table.more > 0 && <p className={`border-t border-row-line py-2.5 text-[12.5px] text-text-secondary ${EDGE}`}>and {table.more} more</p>}
        </div>
      )}
      {(lines.length > 0 || end !== null) && (
        <dl className={boxed ? "" : "border-t border-row-line"}>
          {lines.map((line, index) => (
            <Line key={index} label={line.label} value={line.value} />
          ))}
          {end !== null && (
            <Strip label={end.label}>
              <CellText value={end.value} />
            </Strip>
          )}
        </dl>
      )}
      {warnings.length > 0 && (
        <div className={`flex items-start gap-2.5 border-t border-row-line py-3 text-[13px] leading-[1.45] max-lg:text-[14px] ${EDGE}`}>
          <Pill tone="bad">Check</Pill>
          <ul className="flex min-w-0 flex-col gap-1">
            {warnings.map((warning, index) => (
              <li key={index} className="[overflow-wrap:anywhere]">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
