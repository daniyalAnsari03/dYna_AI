"use client";

import { said, t } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Switch from "@/components/ui/Switch";
import { ApiError } from "@/lib/errors";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged, useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog, say } from "@/lib/businessDialogs";
import {
  addStyle, archiveStyle, awayOf, baseUnit, cellKey, changeStyleStock, COLOURS, countStyle, draftOf, editStyle, GAZ, holds, inOrder, isMetre, joined, MAX_COLOURS, MAX_SIZES,
  otherLength, ownWord, partText, readCells, readStyle, readStyleForm, same, SIZE_SETS, stockOf, styleHistory, styleWords, type Style, type StyleDraft, type Words,
} from "@/lib/businessStyles";
import { freeOf, rateRange, readStock, type StockParts } from "@/lib/businessStock";
import { addProduct, amount, REASONS, typedNumber, unitsOf, type Reason } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { DataTable } from "./DataView";
import { ChoiceField, NumberField, TextField, useSaver } from "./forms";
import { BOX, Chevron, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import ProductForm, { type Shared } from "./ProductForm";
import { DivideNote } from "./DivideForm";
import { RateBox, StockTable } from "./StockTable";
import { ThaanPicker } from "./ThaanPicker";
import { useLoaded } from "./useLoaded";
import { Chip, Dot, halfWritten, Lines, OwnField, PickField, PriceGrid, Seg, VariantGrid, WordChips } from "./variantParts";

type Saving = { currency: string; busy: boolean; setBusy: (busy: boolean) => void };
type Kind = StyleDraft["kind"];

const NO_WORDS: Words = { colours: [], sizes: [], units: [], categories: [] };
const count = (text: string) => typedNumber(text) || 0;
const Sub = ({ children }: { children: ReactNode }) => <p className="mb-1.5 font-medium">{children}</p>;
const LINK = "ui-focus inline-flex items-center gap-1.5 self-start rounded text-text-secondary hover:text-text max-lg:py-1.5";

/** A new product in a shop with sizes and colours: first how it is sold, then its fields. */
export function NewProduct({ currency, busy, setBusy }: Saving) {
  const phone = useIsPhone();
  const [kind, setKind] = useState<Kind>("size");
  const [shared, setShared] = useState<Shared>({ name: "", category: "", retail: "", wholesale: "", cost: "", about: "" });
  const { data } = useLoaded("style-words", styleWords);
  const words = data ?? NO_WORDS;
  const head = (
    <div>
      <Sub>{t("How do you sell it?")}</Sub>
      <Seg<Kind>
        label={t("How do you sell it?")}
        value={kind}
        onPick={setKind}
        items={[{ key: "size", label: t("By size") }, { key: "length", label: phone ? t("Gaz, metre") : t("By gaz or metre") }, { key: "none", label: t("No size") }]}
      />
    </div>
  );
  const both = { currency, busy, setBusy, head, start: shared, onShared: setShared, words };
  return kind === "none" ? <ProductForm product={null} {...both} /> : <StyleForm key={kind} style={null} kind={kind} {...both} />;
}

/** The details of a product in sizes and colours that is there. */
export function ChangeStyle({ style, ...rest }: Saving & { style: Style }) {
  const { data } = useLoaded("style-words", styleWords);
  return <StyleForm style={style} words={data ?? NO_WORDS} {...rest} />;
}

function StyleForm({ style, kind, words, head, start, onShared, currency, busy, setBusy }: Saving & {
  style: Style | null;
  kind?: Kind;
  words: Words;
  head?: ReactNode;
  start?: Shared;
  onShared?: (shared: Shared) => void;
}) {
  const phone = useIsPhone();
  const [draft, setDraft] = useState<StyleDraft>(() => ({ ...draftOf(style), ...(kind === undefined ? {} : { kind }), ...start }));
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const { save, error, setError } = useSaver(setBusy);
  const fresh = style === null;
  const byLength = draft.kind === "length";
  const unit = draft.unit.trim() || "unit";
  const per = byLength ? t` for 1 ${unit}` : t(" price");

  const set = (part: Partial<StyleDraft>) => {
    setError(null);
    const next = { ...draft, ...part };
    setDraft(next);
    onShared?.({ name: next.name, category: next.category, retail: next.retail, wholesale: next.wholesale, cost: next.cost, about: next.about ?? "" });
  };
  const cell = (key: string, text: string) => set({ cells: { ...draft.cells, [key]: text } });

  const submit = () => {
    const read = readStyleForm(draft, style === null ? null : baseUnit(style));
    if ("mistake" in read) return setError(read.mistake);
    const { form, opening } = read;
    if (!fresh) return void save(form, (id) => editStyle(id, style, form));
    if (form.sizes.length > 0 || form.colours.length > 0) return void save(read, (id) => addStyle(id, form, opening));
    // cloth without colours is one product with its units
    const { name, category, base_unit, units, low_stock_at, retail, wholesale, description } = form;
    const first = opening === null ? null : { qty: opening.cells[0]!.qty, unit: opening.unit, cost: opening.cost };
    void save(read, (id) => addProduct(id, { name, category, base_unit, units, low_stock_at, retail, wholesale, description, nicknames: [] }, first));
  };

  return (
    <>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const half = halfWritten(event.currentTarget);
          if (half === null) submit();
          else setError(half);
        }}
      >
        {head}
        <div className="flex gap-3">
          <TextField label={t("Name")} value={draft.name} maxLength={80} autoFocus={!phone && fresh} onChange={(name) => set({ name })} />
          <PickField label={t("Category")} value={draft.category} words={words.categories} maxLength={60} onChange={(category) => set({ category })} />
        </div>
        {byLength && fresh && <UnitChips unit={draft.unit} words={words.units} onPick={(next) => set({ unit: next })} />}
        {byLength && <LengthBox draft={draft} unit={unit} onChange={set} />}
        <div className="flex gap-3 max-lg:flex-wrap [&>div]:max-lg:min-w-[calc(50%-6px)]">
          <NumberField label={t`Retail${per}`} value={draft.retail} after={currency} onChange={(retail) => set({ retail })} />
          <NumberField label={t`Wholesale${per}`} value={draft.wholesale} after={currency} onChange={(wholesale) => set({ wholesale })} />
          {fresh && <NumberField label={t`Purchase rate${byLength ? t` for 1 ${unit}` : ""}`} value={draft.cost} after={currency} onChange={(cost) => set({ cost })} />}
        </div>
        <WordChips
          title={t("Colours")}
          own={t("Write a colour")}
          maxLength={24}
          dots
          words={joined(words.colours, COLOURS)}
          chosen={draft.colours}
          onChange={(colours) => (colours.length > MAX_COLOURS ? setError(t`One product can have ${MAX_COLOURS} colours.`) : set({ colours }))}
        />
        {draft.kind === "size" && (
          <SizeChips sizes={draft.sizes} words={words.sizes} onChange={(sizes) => (sizes.length > MAX_SIZES ? setError(t`One product can have ${MAX_SIZES} sizes.`) : set({ sizes }))} />
        )}
        {fresh && draft.kind === "size" && draft.sizes.length > 0 && (
          <div>
            <Sub>{t("Stock now")}</Sub>
            <VariantGrid mode="edit" sizes={draft.sizes} colours={draft.colours} cells={draft.cells} onChange={cell} numbers={count} />
          </div>
        )}
        {fresh && byLength && (
          <div>
            <Sub>{t("Stock now")}</Sub>
            <LengthStock colours={draft.colours} unit={unit} cells={draft.cells} onChange={cell} />
          </div>
        )}
        <TextField label={t("About it, if you want")} value={draft.about ?? ""} maxLength={500} onChange={(about) => set({ about })} />
        {draft.sizes.length > 1 && <SizePrices draft={draft} currency={currency} onChange={(prices) => set({ prices })} />}
        <ErrorLine>{error}</ErrorLine>
        <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
          {busy ? t("Saving…") : fresh ? t("Save product") : t("Save changes")}
        </button>
        {!fresh && (
          <button type="button" disabled={busy} onClick={() => setConfirm(archiveState(style))} className={`${GHOST_BTN} w-full shrink-0 !text-bad`}>
            <Icon name="trash" size={16} />{" "}{t("Remove from list")}
          </button>
        )}
      </form>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

function UnitChips({ unit, words, onPick }: { unit: string; words: readonly string[]; onPick: (unit: string) => void }) {
  const ready = [t("Gaz"), t("Metre")];
  const chips = holds(ready, unit) || unit === "" ? ready : [...ready, unit];
  return (
    <div role="group" aria-label={t("Unit")}>
      <Sub>{t("Unit")}</Sub>
      <div className="flex flex-wrap gap-2">
        {chips.map((word) => (
          <Chip key={word} on={same(word, unit)} onClick={() => onPick(holds(ready, word) ? word.toLowerCase() : word)}>
            {word}
          </Chip>
        ))}
        <OwnField label={t("Write a unit")} maxLength={30} onAdd={(typed) => onPick(ownWord(typed, [...words, "gaz", "metre"]))} />
      </div>
    </div>
  );
}

/** The other length and a full thaan. */
function LengthBox({ draft, unit, onChange }: { draft: StyleDraft; unit: string; onChange: (part: Partial<StyleDraft>) => void }) {
  const [thaan, setThaan] = useState(false);
  const other = otherLength(unit);
  const line = "flex w-full items-center gap-3 border-t border-row-line px-4 py-3 text-left first:border-t-0 max-lg:py-[13px]";
  const press = `${line} outline-none hover:bg-card-strip focus-visible:bg-card-strip`;
  const small = "mt-0.5 block text-[12.5px] leading-[1.4] text-text-secondary max-lg:text-[13.5px]";
  return (
    <div className={`${BOX} shrink-0`}>
      {other !== null && (
        <button type="button" role="switch" aria-checked={draft.both} onClick={() => onChange({ both: !draft.both })} className={press}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t("Also sell in")}{" "}{other.name}</span>
            <span className={small}>{isMetre(unit) ? t`1 metre = ${amount(1 / GAZ)} gaz` : t`1 gaz = ${GAZ} metre`}{t(". dYna changes it for you.")}</span>
          </span>
          <Switch on={draft.both} size="md" />
        </button>
      )}
      {thaan ? (
        <div className={line}>
          <span className="flex-1 font-medium">{t("1 thaan has")}</span>
          <SmallBox label={t("1 thaan has")} value={draft.thaan} after={unit} autoFocus onChange={(value) => onChange({ thaan: value })} />
        </div>
      ) : (
        <button type="button" onClick={() => setThaan(true)} className={press}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{draft.thaan.trim() === "" ? t("Add a full thaan") : t`1 thaan = ${draft.thaan} ${unit}`}</span>
            <span className={small}>{t("For buying and selling a full thaan")}</span>
          </span>
          <Icon name="pencil" size={16} className="text-text-secondary" />
        </button>
      )}
    </div>
  );
}

/** A small number box inside a row. */
export function SmallBox({ label, value, after, placeholder, autoFocus, className = "w-[150px]", onChange }: { label: string; value: string; after?: string; placeholder?: string; autoFocus?: boolean; className?: string; onChange: (value: string) => void }) {
  return (
    <span className={`flex h-10 min-w-0 shrink-0 items-center justify-between gap-2 rounded-[9px] border border-input-line bg-input px-3 focus-within:border-outline max-lg:h-11 ${className}`}>
      <input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        inputMode="decimal"
        autoComplete="off"
        maxLength={16}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        className="h-full w-full min-w-0 bg-transparent tabular-nums outline-none placeholder:text-text-secondary max-lg:text-[16px]"
      />
      {after !== undefined && <span className="shrink-0 text-[13px] text-text-secondary">{after}</span>}
    </span>
  );
}

/** One row for each colour of cloth. */
function LengthStock({ colours, unit, cells, stock, onChange }: { colours: readonly string[]; unit: string; cells: Readonly<Record<string, string>>; stock?: ReadonlyMap<string, string>; onChange: (key: string, text: string) => void }) {
  return (
    <div className={`${BOX} shrink-0`}>
      {(colours.length === 0 ? [null] : colours).map((colour) => {
        const key = cellKey(colour, null);
        return (
          <div key={key} className="flex items-center gap-2.5 border-t border-row-line px-4 py-2 first:border-t-0">
            <Dot colour={colour} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{colour ?? t("All")}</span>
              {stock !== undefined && <span className="block text-[12.5px] text-text-secondary">{stock.get(key)}</span>}
            </span>
            <SmallBox label={t`Stock of ${colour ?? t("this cloth")}`} value={cells[key] ?? ""} after={unit} onChange={(text) => onChange(key, text)} />
          </div>
        );
      })}
    </div>
  );
}

/** Lists of sizes that are ready to tap, then the chosen sizes. */
function SizeChips({ sizes, words, onChange }: { sizes: string[]; words: readonly string[]; onChange: (sizes: string[]) => void }) {
  const ready = SIZE_SETS.flatMap((set) => set.sizes);
  return (
    <div role="group" aria-label={t("Sizes")}>
      <Sub>{t("Sizes")}</Sub>
      <div className="mb-2 flex flex-wrap gap-2">
        {SIZE_SETS.map((set) => (
          <Chip
            key={set.name}
            on={set.sizes.some((size) => holds(sizes, size))}
            // another list takes the place of the one before; own words stay
            onClick={() => onChange([...set.sizes, ...sizes.filter((size) => !holds(ready, size))])}
          >
            {set.name}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {sizes.map((size) => (
          <Chip key={size} on x label={t`Remove ${size}`} onClick={() => onChange(sizes.filter((item) => item !== size))}>
            {size}
          </Chip>
        ))}
        <OwnField
          label={t("Write a size")}
          maxLength={12}
          onAdd={(typed) => {
            const size = ownWord(typed, [...words, ...ready]);
            if (!holds(sizes, size)) onChange([...sizes, size]);
          }}
        />
      </div>
    </div>
  );
}

/** "Other price for a size" and the sizes that have one. */
function SizePrices({ draft, currency, onChange }: { draft: StyleDraft; currency: string; onChange: (prices: StyleDraft["prices"]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const prices = draft.prices.filter((row) => holds(draft.sizes, row.size));
  const free = draft.sizes.filter((size) => !prices.some((row) => same(row.size, size)));
  const now = prices.find((row) => row.size === open);
  const text = (row: StyleDraft["prices"][number]) => [row.retail, row.wholesale && t`${row.wholesale} wholesale`].filter(Boolean).join(", ");
  const put = (part: { retail?: string; wholesale?: string }) => onChange(draft.prices.map((row) => (row.size === open ? { ...row, ...part } : row)));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {free.length > 0 && (
          <PopMenu
            label={t("Other price for a size")}
            align="start"
            width={180}
            maxHeight={300}
            triggerClassName={`${LINK} mr-auto !self-center`}
            items={free.map((size) => ({
              label: size,
              onSelect: () => {
                onChange([...prices, { size, retail: "", wholesale: "" }]);
                setOpen(size);
              },
            }))}
          >
            <Icon name="plus" size={15} />{" "}{t("Other price for a size")}
          </PopMenu>
        )}
        {prices.map((row) => (
          <span key={row.size} className="inline-flex h-[34px] items-center gap-2 rounded-[9px] bg-sel px-3 max-lg:h-[40px]">
            <button type="button" onClick={() => setOpen(row.size)} className="ui-focus rounded tabular-nums">
              <span className="font-medium">{row.size}</span> {text(row)} {text(row) !== "" && currency}
            </button>
            <button type="button" aria-label={t`Remove the price of ${row.size}`} onClick={() => onChange(prices.filter((item) => item !== row))} className="ui-focus rounded text-text-secondary hover:text-text">
              <Icon name="close" size={13} />
            </button>
          </span>
        ))}
      </div>
      {now !== undefined && (
        <div className="flex gap-3">
          <NumberField key={`r-${now.size}`} label={t`Retail rate of ${now.size}`} value={now.retail} after={currency} autoFocus onChange={(retail) => put({ retail })} />
          <NumberField key={`w-${now.size}`} label={t`Wholesale of ${now.size}`} value={now.wholesale} after={currency} onChange={(wholesale) => put({ wholesale })} />
        </div>
      )}
    </div>
  );
}

function archiveState(style: Style): ConfirmState {
  // one id for this question: a second press does not run twice
  const id = crypto.randomUUID();
  const left = stockOf(style);
  return {
    title: t`Remove ${style.name} from the list?`,
    body: t`${left > 0 ? t`${amount(left)} ${baseUnit(style)} are still in stock. They will not be counted now.` : t("It will not show in your products.")} All its sizes and colours go too. The old history stays.`,
    confirmLabel: t("Remove"),
    run: async () => {
      try {
        const { card } = await archiveStyle(id, style.id);
        stockChanged();
        say(card.saved === null ? t("Saved") : said(card.saved));
        closeDialog();
      } catch (reason) {
        throw new ApiError(businessErrorMessage(reason), 409);
      }
    },
  };
}

// ---------------------------------------------------------------- one style

const stockMap = (style: Style) => new Map(style.rows.map((row) => [cellKey(row.colour, row.size), row.stock]));

export function StyleDetails({ style: first, leader, places, currency }: { style: Style; leader: boolean; places: boolean; currency: string }) {
  const phone = useIsPhone();
  const version = useStockVersion();
  const { data, error } = useLoaded(`${first.id}-${version}`, () => readStyle(first.id));
  const { data: stock, error: noStock } = useLoaded(`stock-${first.id}-${version}`, () => readStock(first.id));
  const parts = stock?.parts ?? null;
  const style = data ?? first;
  const unit = baseUnit(style);
  const out = style.rows.filter((row) => row.state === "out").map(partText);
  const units = style.rows[0]?.units ?? [];
  const away = awayOf(style);
  // sizes across, colours down; without sizes every colour is a row that opens
  const grid = style.sizes.length > 1;
  const rates = grid ? new Map(style.rows.map((row) => [cellKey(row.colour, row.size), rateRange(row, parts?.[row.id], currency)])) : null;
  const known = rates === null ? [] : [...rates.values()].flatMap((rate) => rate ?? []);
  // sizes and colours together: one line while all cost the same, otherwise a table of their own
  const both = grid && style.colours.length > 1;
  const differ = new Set(known).size > 1;
  const actions = [
    { icon: "box", title: t("Goods came or went"), sub: t("Write it in the table"), go: () => openDialog({ kind: "style-stock", style }) },
    { icon: "check", title: t("Count the stock"), sub: t("Write how much is really there"), go: () => openDialog({ kind: "style-count", style }) },
    ...(places ? [{ icon: "arrowRight" as const, title: t("Move goods"), sub: t("To another place"), go: () => openDialog({ kind: "move-goods", product: null, from: null }) }] : []),
    { icon: "pencil", title: t("Change"), sub: t("Name, colours, sizes, prices"), go: () => openDialog({ kind: "style-form", style }) },
    { icon: "clock", title: t("Stock history"), sub: t("The last 90 days"), go: () => openDialog({ kind: "style-history", style }) },
  ] as const;
  return (
    <>
      {grid ? (
        <>
          <VariantGrid mode="read" sizes={style.sizes} colours={style.colours} stock={stockMap(style)} prices={both || known.length === 0 ? undefined : rates!} />
          {both && differ && <PriceGrid sizes={style.sizes} colours={style.colours} prices={rates!} />}
          <HeldBox style={style} parts={parts} />
        </>
      ) : (
        <StockTable rows={inOrder(style)} parts={parts} head={style.colours.length > 0 ? t("Colour") : t("Size")} nameOf={(row) => row.colour ?? row.size ?? row.name} total currency={currency} />
      )}
      <RateBox product={{ base_unit: unit, units, retail: style.retail, wholesale: style.wholesale }} others={style.size_prices} currency={currency} />
      {leader && <DivideNote rows={style.rows} parts={parts} id={style.id} name={style.name} />}
      <Facts
        rows={[
          ...(away === "" ? [] : [[t("With other shops"), away] as const]),
          // the table has the colours only; this is the size they all have
          ...(style.sizes.length === 1 && style.colours.length > 0 ? [[t("Size"), style.sizes[0]!] as const] : []),
          ...(unit === "piece" ? [] : [[t("Unit"), unit] as const]),
          ...units.map((item) => [t`1 ${item.name}`, `${amount(item.contains)} ${unit}`] as const),
          ...(style.category === null ? [] : [[t("Category"), style.category] as const]),
          ...(style.description ? [[t("About it"), style.description] as const] : []),
          ...(both && known.length > 0 && !differ ? [[t("Purchase rate"), known[0]!] as const] : []),
          ...(out.length === 0 ? [] : [[t("Out of stock"), <span key="out" className="text-bad">{out.slice(0, 8).join(", ")}{out.length > 8 && t` and ${out.length - 8} more`}</span>] as const]),
        ]}
      />
      <ErrorLine>{error ?? noStock}</ErrorLine>
      {leader &&
        (phone ? (
          <div className={`${BOX} shrink-0`}>
            {actions.map((item) => (
              <Row key={item.title} left={<IconBox name={item.icon} />} title={item.title} sub={item.sub} right={<Chevron />} onClick={item.go} />
            ))}
          </div>
        ) : (
          <div className="flex shrink-0 flex-wrap gap-2.5">
            {actions.map((item, at) => (
              <button key={item.title} type="button" onClick={item.go} className={`${at === 0 ? MAIN_BTN : GHOST_BTN} flex-1 !px-3`}>
                {item.title}
              </button>
            ))}
          </div>
        ))}
    </>
  );
}

/** The lines of a product; no empty box. */
const Facts = ({ rows }: Parameters<typeof Lines>[0]) => (rows.length === 0 ? null : <Lines rows={rows} />);

/** Sizes that open orders hold, and what is left to sell; nothing while no order holds one. */
function HeldBox({ style, parts }: { style: Style; parts: StockParts | null }) {
  const held = inOrder(style).flatMap((row) => {
    const part = parts?.[row.id];
    return part === undefined || part.held <= 0 ? [] : [[partText(row), t`${amount(part.held)} in orders, ${amount(freeOf(row, part))} free to sell`] as const];
  });
  return held.length === 0 ? null : <Lines rows={held} />;
}

export function StyleHistory({ style }: { style: Style }) {
  const { data, error } = useLoaded(style.id, () => styleHistory(style.id));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <p className="text-text-secondary">{t("Stock history of the last 90 days")}</p>
      {data.rows.length === 0 ? (
        <p className="leading-[1.5]">{t("Nothing changed in these days.")}</p>
      ) : (
        <div className={`${BOX} shrink-0`}>
          <DataTable columns={data.columns} rows={data.rows} label={data.title} />
        </div>
      )}
      {data.total > data.rows.length && (
        <p className="text-[12.5px] text-text-secondary">
          {t("The newest")}{" "}{data.rows.length}{" "}{t("of")}{" "}{data.total}{" "}{t("changes")}
        </p>
      )}
    </>
  );
}

/** The amounts of one style: a grid for sizes, rows for cloth. */
function Amounts({ style, unit, cells, onChange }: { style: Style; unit: string; cells: Record<string, string>; onChange: (key: string, text: string) => void }) {
  const base = baseUnit(style);
  if (style.sizes.length > 0) return <VariantGrid mode="edit" sizes={style.sizes} colours={style.colours} stock={stockMap(style)} cells={cells} onChange={onChange} numbers={count} />;
  const left = new Map(style.rows.map((row) => [cellKey(row.colour, row.size), t`${amount(row.stock)} ${base} in dYna`]));
  return <LengthStock colours={style.colours} unit={unit} cells={cells} stock={left} onChange={onChange} />;
}

function UnitPick({ style, unit, onPick }: { style: Style; unit: string; onPick: (unit: string) => void }) {
  const units = unitsOf(style.rows[0] ?? { base_unit: "piece", units: [] });
  if (units.length < 2) return null;
  return <Seg label={t("Unit")} value={unit} onPick={onPick} items={units.map((item) => ({ key: item.name, label: item.name }))} />;
}

/** Goods of one style that came in or went out without a sale. */
export function StyleStockForm({ style, currency, busy, setBusy }: Saving & { style: Style }) {
  const [reason, setReason] = useState<Reason>("received");
  const [unit, setUnit] = useState(baseUnit(style));
  const [cells, setCells] = useState<Record<string, string>>({});
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const { save, error, setError, asking } = useSaver(setBusy);
  const about = REASONS.find((item) => item.reason === reason)!;
  const submit = () => {
    const read = readCells(style, cells);
    const price = typedNumber(cost);
    if ("mistake" in read) return setError(read.mistake);
    if (read.items.length === 0) return setError(about.comes ? t("Write how many came.") : t("Write how many went."));
    if (Number.isNaN(price)) return setError(t("Purchase rate: write only a number."));
    const body = { items: read.items, unit, reason, cost: reason === "received" ? price : null, note: note.trim() || null };
    void save(body, (id) => changeStyleStock(id, style.id, body));
  };
  if (asking.question !== null) return <ThaanPicker asking={asking} busy={busy} />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}
    >
      <ChoiceField
        label={t("What happened")}
        value={about.label}
        width={300}
        choices={REASONS.map((item) => ({ label: item.label, hint: item.text, on: item.reason === reason, pick: () => setReason(item.reason) }))}
      />
      <UnitPick style={style} unit={unit} onPick={setUnit} />
      <div>
        <Sub>{about.comes ? t("How many came") : t("How many went")}</Sub>
        <Amounts
          style={style}
          unit={unit}
          cells={cells}
          onChange={(key, text) => {
            setError(null);
            setCells((now) => ({ ...now, [key]: text }));
          }}
        />
      </div>
      {reason === "received" && <NumberField label={t`Purchase rate per ${unit}`} value={cost} after={currency} onChange={setCost} />}
      <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

/** What was really counted; an empty box stays as it is. */
export function StyleCountForm({ style, busy, setBusy }: Saving & { style: Style }) {
  const [unit, setUnit] = useState(baseUnit(style));
  const [cells, setCells] = useState<Record<string, string>>({});
  const { save, error, setError, asking } = useSaver(setBusy);
  const submit = () => {
    const read = readCells(style, cells, true);
    if ("mistake" in read) return setError(read.mistake);
    if (read.items.length === 0) return setError(t("Write how many you counted."));
    void save({ ...read, unit }, (id) => countStyle(id, style.id, { items: read.items, unit }));
  };
  if (asking.question !== null) return <ThaanPicker asking={asking} busy={busy} />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}
    >
      <p className="leading-[1.5] text-text-secondary">{t("Write how many are really there. An empty box stays as it is, 0 means nothing is left.")}</p>
      {awayOf(style) !== "" && <p className="leading-[1.5] text-text-secondary">{t("With other shops:")}{" "}{awayOf(style)}{t(". Count them too.")}</p>}
      <UnitPick style={style} unit={unit} onPick={setUnit} />
      <Amounts
        style={style}
        unit={unit}
        cells={cells}
        onChange={(key, text) => {
          setError(null);
          setCells((now) => ({ ...now, [key]: text }));
        }}
      />
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save count")}
      </button>
    </form>
  );
}
