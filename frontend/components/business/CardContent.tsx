import { said, saidLabel, t } from "@/lib/businessWords";
import type { ReactNode } from "react";
import { PART } from "@/lib/businessSales";
import { hueOf } from "@/lib/businessColours";
import { colourIn, coloursIn, joined } from "@/lib/businessStyles";
import type { Card, Cell } from "@/lib/businessWork";
import { CellText, DataTable, Named } from "./DataView";
import { Pill } from "./parts";
import { DeliveryRates, DeliveryTable, DeliveryStock, type PickRate } from "./DeliveryCardParts";

/** What will be saved: the server wrote every word and figure of it. This file only gives it its look. */

/** Money that is still owed after this card: "Rs 20,000", but not "Rs 0" and not an advance. */
const OWED = /^(balance of|udhaar$|still to pay$|we have to pay)/i;
export const isOwed = (label: string, value: Cell) => {
  const text = typeof value === "string" ? value : value.to;
  return OWED.test(label) && /^[^\d-]{0,5}[\d,.]+$/.test(text) && /[1-9]/.test(text);
};

/** "1 thaan (25 gaz)" as a large and a small part */
export const inTwo = (text: string): [string, string | null] => {
  const parts = /^(.+?) \(([^()]+)\)$/.exec(text);
  return parts === null ? [text, null] : [parts[1]!, parts[2]!];
};

/** The width of the card gives every size in it (globals.css, biz-card), so it looks the same on every screen. */
export function CardShell({ children }: { children: ReactNode }) {
  return (
    <div className="biz-fit">
      <div className="biz-card">{children}</div>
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

/** The shade of a colour; a name without a known shade shows its first letter. */
function Swatch({ colour, dot = false }: { colour: string; dot?: boolean }) {
  const hue = hueOf(colour);
  return (
    <span aria-hidden="true" className={dot ? "biz-dot" : "biz-swatch"} style={hue === undefined ? undefined : { background: hue }}>
      {hue === undefined && colour.slice(0, 1).toUpperCase()}
    </span>
  );
}

function ProductBox({ name, colour, what, figure }: { name: string; colour: string | null; what: string; figure: string }) {
  const [title, ...kind] = name.split(", ");
  const [large, small] = inTwo(figure);
  return (
    <div className="biz-tile biz-one">
      {(kind.length > 0 || colour !== null) && <Swatch colour={colour ?? colourIn(name) ?? kind[0]!} />}
      <p className="min-w-0 flex-1">
        <span className="biz-strong block">{title}</span>
        {kind.length > 0 && <span className="biz-sub block">{kind.join(", ")}</span>}
      </p>
      <p className="max-w-[55%] text-right">
        <span className="biz-price block">{large}</span>
        <span className="biz-sub block">{small === null ? saidLabel(what) : `${saidLabel(what)}: ${saidLabel(small)}`}</span>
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

const Grid = ({ label, count, children }: { label: string; count: number; children: ReactNode }) => (
  <ul aria-label={label} className="biz-grid" style={{ gridTemplateColumns: `repeat(${Math.min(count, 3)}, minmax(0, 1fr))` }}>
    {children}
  </ul>
);

function ColourBoxes({ boxes, what, unit }: { boxes: { colour: string; figure: string }[]; what: string; unit: string | null }) {
  return (
    <Grid label={saidLabel(what)} count={boxes.length}>
      {boxes.map(({ colour, figure }) => (
        <li key={colour} className="biz-tile">
          <Swatch colour={colour} />
          <span className="biz-label mt-[calc(12*var(--u))] block">{colour}</span>
          <span className="flex flex-wrap items-baseline gap-x-[calc(6*var(--u))]">
            <span className="biz-figure">{figure}</span>
            <span className="biz-sub">{unit ?? saidLabel(what)}</span>
          </span>
        </li>
      ))}
    </Grid>
  );
}

type CardLine = Card["lines"][number];
const PRICE = /^((?:Purchase|Retail|Wholesale) rate) per (.+)$/;
const PRICE_ORDER = ["Purchase rate", "Retail rate", "Wholesale rate"];
/** The plain prices of a new product. One price alone, an old and a new price, or a price for each size stay lines. */
export function priceBoxes(lines: readonly CardLine[]): { name: string; unit: string; value: string; line: CardLine }[] {
  const found = lines.flatMap((line) => {
    const words = PRICE.exec(line.label);
    return words === null ? [] : [{ name: words[1]!, unit: words[2]!, value: line.value, line }];
  });
  if (found.length < 2 || !found.every((box): box is (typeof found)[number] & { value: string } => typeof box.value === "string" && /^(—|[^\d,]{0,5}[\d,.]+)$/.test(box.value))) return [];
  return found.sort((a, b) => PRICE_ORDER.indexOf(a.name) - PRICE_ORDER.indexOf(b.name));
}

/** "1 thaan = 25 gaz, 1 metre = 1.09 gaz" becomes a line for each unit. */
export function unitLines(line: CardLine): CardLine[] {
  if ((line.label !== "Other units" && line.label !== "Boxes and packs") || typeof line.value !== "string") return [line];
  const units = line.value.split(", ").map((unit) => unit.split(" = "));
  return units.every((unit) => unit.length === 2) ? units.map(([label, value]) => ({ label: label!, value: value! })) : [line];
}

const wordOf = (card: Card, label: string): string | null => {
  const value = card.lines.find((line) => line.label === label)?.value;
  return typeof value === "string" ? value : null;
};

/** "Lawn, Red" has one colour, "Lawn: Red, White" has two */
/** What a closed card tells at one look: the colours, how much, and the money. Only words the card already holds. */
export function shortOf(card: Card): { colours: string[]; goods: string | null; money: string | null } {
  const { table, total } = card;
  const money = total?.value ?? null;
  const amount = wordOf(card, "Stock now") ?? wordOf(card, "Opening stock") ?? wordOf(card, "Quantity");
  const goods = amount === null ? null : inTwo(amount)[0];
  const boxes = colourBoxes(table);
  if (boxes !== null) return { colours: boxes.map((box) => box.colour), goods, money };
  const one = oneProduct(table);
  if (one !== null) return { colours: [colourIn(one.name) ?? []].flat(), goods: inTwo(one.figure)[0], money };
  if (table !== null && table.columns[0]?.label === "Product") {
    const names = table.rows.flatMap(([name]) => (typeof name === "string" && !name.startsWith(PART) ? [name] : []));
    const count = names.length + table.more;
    return { colours: [...new Set(names.flatMap(coloursIn))], goods: goods ?? (count > 1 ? t`${count} products` : null), money };
  }
  return { colours: [], goods, money };
}

/** "Saved. Lawn was added." becomes the title "Lawn added"; "This is sale 5" goes to the line under it. */
export function savedWords(saved: string | null, card: Card): { title: string; sub: string } {
  const text = (saved ?? "").replace(/^Saved\.\s*/, "").replace(/\.$/, "");
  // cards of the days before wrote "This is sale 5"
  const [, first, extra] = /^(.+)\. (This is .+)$/.exec(text) ?? [null, text, null];
  const title = first!.replace(/^(.*) was (added|changed)$/, "$1 $2");
  const line = card.lines[0]?.value;
  const about =
    wordOf(card, "Category") ??
    (card.name !== null && !title.includes(card.name) ? card.name : null) ??
    (extra !== null ? null : (oneProduct(card.table)?.name ?? (card.table === null && typeof line === "string" && line.length <= 40 ? line : null)));
  return title === "" ? { title: t("Saved"), sub: about ?? "" } : { title: said(title), sub: [t("Saved"), extra, about].filter(Boolean).join(" · ") };
}

export function ShortSide({ card }: { card: Card }) {
  const { colours, goods, money } = shortOf(card);
  return (
    <>
      {colours.length > 0 && (
        <span aria-hidden="true" className="biz-dots">
          {colours.map((colour) => (
            <Swatch key={colour} colour={colour} dot />
          ))}
        </span>
      )}
      {(goods ?? money) !== null && (
        <span className="biz-side">
          <span className="biz-title block">{goods ?? money}</span>
          {goods !== null && money !== null && <span className="biz-sub block">{money}</span>}
        </span>
      )}
    </>
  );
}

/** The colours in the value of a line that tells about goods: "Colours", "Still with …", "Retail rate used". */
export function lineColours(label: string, value: CardLine["value"]): string[] {
  const words = typeof value === "string" ? [value] : [value.from, value.to];
  if (/^Colours?$/.test(label)) return joined(words.flatMap((word) => coloursIn(`: ${word}`)));
  return /^(Still with |Retail rate used$)/.test(label) ? joined(words.flatMap(coloursIn)) : [];
}

/** headed: the name and the category already stand above */
export function CardContent({ card, headed = false, pickRate, busy = false }: { card: Card; headed?: boolean; pickRate?: PickRate | undefined; busy?: boolean }) {
  const { name, table, total, warnings } = card;
  const one = card.delivery ? null : oneProduct(table);
  const colours = colourBoxes(table);
  const prices = priceBoxes(card.lines);
  const names = colours?.map((box) => box.colour).join(", ");
  const own = card.lines.filter(
    (line) =>
      !(line.label === "Colours" && colours !== null && line.value === names) &&
      !(headed && line.label === "Category" && typeof line.value === "string") &&
      !prices.some((box) => box.line === line),
  );
  // the amount of the only product is the total: it is not written twice
  const rest = (one?.rest ?? []).filter((line) => !(line.label === "Amount" && total !== null && line.value === total.value));
  // "Rs 800 per gaz (wholesale)" says already which rate it is
  const double = (line: CardLine) => line.label === "Rate" && rest.some((other) => other.label === "Rate" && String(other.value).toLowerCase().includes(`(${String(line.value).toLowerCase()})`));
  const all = [...rest, ...own.filter((line) => !double(line)).flatMap(unitLines)];
  // without a total, what stays with the other shop is the result of the card
  const end = total ?? all.find((line) => line.label.startsWith("Still with ")) ?? null;
  const lines = all.filter((line) => line !== end);
  return (
    <div className={card.delivery ? "biz-body biz-delivery" : "biz-body"}>
      {!headed && name !== null && <p className="biz-strong"><Named name={name} /></p>}
      {one !== null && <ProductBox name={one.name} colour={card.colours?.[0] ?? null} what={one.what} figure={one.figure} />}
      {colours !== null && <ColourBoxes boxes={colours} what={table!.columns[1]!.label} unit={wordOf(card, "Unit")} />}
      {one === null && colours === null && table !== null && (
        <div className="biz-frame">
          {card.delivery ? <DeliveryTable card={card} table={table} /> : <DataTable columns={table.columns} rows={table.rows} colours={card.colours?.map((colour) => (colour === null ? [] : [colour]))} label={card.title} allColours />}
          {table.more > 0 && <p className="biz-sub border-t border-input-line px-[17px] py-2.5">{t("and")}{" "}{table.more}{" "}{t("more")}</p>}
        </div>
      )}
      {prices.length > 0 && (
        <Grid label={t("Prices")} count={prices.length}>
          {prices.map((box) => (
            <li key={box.name} className="biz-tile flex flex-col justify-between">
              <span className="biz-label">
                {saidLabel(box.name)}, <span className="biz-unit">1 {box.unit}</span>
              </span>
              <span className="biz-price">{box.value}</span>
            </li>
          ))}
        </Grid>
      )}
      {lines.length > 0 && (
        <dl className="biz-frame biz-rows">
          {lines.map(({ label, value }, index) => card.delivery && /, (?:old |new )?stock, /i.test(label) ? (
            <DeliveryStock key={index} label={label} value={value} />
          ) : (
            <div key={index}>
              <dt><Named name={label}>{saidLabel(label)}</Named></dt>
              <dd className={isOwed(label, value) ? "text-bad" : ""}>
                {card.delivery && !card.delivery.fixed && label === "Rate" && pickRate
                  ? <DeliveryRates rate={card.delivery.rate} pick={pickRate} busy={busy} />
                  : <Named name={label} colours={lineColours(label, value)}><CellText value={value} label={label} /></Named>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {end !== null && (
        <dl className="biz-tile biz-end">
          <dt className="biz-title min-w-0">{saidLabel(end.label)}</dt>
          <dd className={`biz-total ${isOwed(end.label, end.value) ? "text-bad" : ""}`}>
            <Named name={end.label} colours={lineColours(end.label, end.value)}><CellText value={end.value} label={end.label} /></Named>
          </dd>
        </dl>
      )}
      {warnings.length > 0 && (
        <div className="flex items-start gap-2.5 text-[13px] leading-[1.45] max-lg:text-[14px]">
          <Pill tone="bad">{t("Check")}</Pill>
          <ul className="flex min-w-0 flex-col gap-1">
            {warnings.map((warning, index) => (
              <li key={index} className="[overflow-wrap:anywhere]">
                {said(warning)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
