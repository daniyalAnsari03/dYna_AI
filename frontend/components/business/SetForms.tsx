"use client";

import { said, t } from "@/lib/businessWords";
import { useState, type Dispatch, type SetStateAction } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { ApiError } from "@/lib/errors";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged, useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog, say } from "@/lib/businessDialogs";
import {
  addSet, addWords, archiveSet, blockOf, blocksOf, blockSizes, blockUnits, canOf, canText, editSet, listSets, newWords, readSetForm, setColours, setFacts, setRate,
  type GoodsSet, type SetBlock, type SetPick,
} from "@/lib/businessSets";
import { rateFor } from "@/lib/businessRates";
import { coloursOf, isStyle, joined, listGoods, ownWord, type Goods } from "@/lib/businessStyles";
import { amount, cash } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { Named } from "./DataView";
import { NumberField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { Finder } from "./SaleForms";
import { SmallBox } from "./StyleForms";
import { AddMore, goodsRow, LineBox, RateText, SmallMenu, UnitSeg } from "./StyleLines";
import { useLoaded } from "./useLoaded";
import { Dot, halfWritten, Lines, OwnField } from "./variantParts";

type Saving = { currency: string; busy: boolean; setBusy: (busy: boolean) => void };

// ---------------------------------------------------------------- on a sale, an order, a price offer

/** The sets of the shop; none for a shop without sizes and colours. */
export function useSets(on: boolean) {
  const version = useStockVersion();
  return useLoaded(`sets-${on}-${version}`, () => (on ? listSets() : Promise.resolve([])));
}

const setHint = (set: GoodsSet, kind: "retail" | "wholesale", currency: string) => {
  const rate = rateFor(set, kind);
  return rate === null ? undefined : cash(rate.rate, currency);
};
/** "Add set": the list opens at once. A shop without sets has no button. */
export function AddSet({ sets, kind, currency, onPick }: { sets: readonly GoodsSet[]; kind: "retail" | "wholesale"; currency: string; onPick: (set: GoodsSet) => void }) {
  if (sets.length === 0) return null;
  return (
    <span className="block min-w-0 flex-1 [&>*]:w-full">
      <PopMenu
        label={t("Add set")}
        align="start"
        width={260}
        maxHeight={320}
        triggerClassName={`${GHOST_BTN} w-full`}
        items={sets.map((set) => ({ label: set.name, hint: setHint(set, kind, currency), onSelect: () => onPick(set) }))}
      >
        <Icon name="plus" size={16} />{" "}{t("Add set")}
      </PopMenu>
    </span>
  );
}

/** One box for each set of the bill. */
export function SetLines({ picks, setPicks, kind, currency }: { picks: readonly SetPick[]; setPicks: Dispatch<SetStateAction<SetPick[]>>; kind: "retail" | "wholesale"; currency: string }) {
  return (
    <>
      {picks.map((pick, at) => {
        const { set, colour } = pick;
        const change = (next: Partial<SetPick>) => setPicks((now) => now.map((row, index) => (index === at ? { ...row, ...next } : row)));
        const left = canOf(pick)?.count;
        const sub = [set.pieces === null ? set.text : t`${amount(set.pieces)} piece in 1 set`, left === undefined ? null : t`${amount(left)} ${colour === null ? "" : `${colour} `}${left === 1 ? "set" : "sets"} left`];
        return (
          <LineBox key={`${set.id}-${at}`} name={set.name} colours={setColours(set)} sub={sub.filter((part) => part !== null).join(", ")} onRemove={() => setPicks((now) => now.filter((_, index) => index !== at))}>
            <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5">
              {set.can.some((row) => row.colour !== null) && (
                <SmallMenu
                  label={t("Colour")}
                  dots
                  value={colour}
                  className="min-w-[130px] flex-1"
                  words={set.can.map((row) => ({ word: row.colour!, hint: row.count === 0 ? t("Out") : t`${amount(row.count)} left` }))}
                  onPick={(word) => change({ colour: word })}
                />
              )}
              <SmallBox label={t`${set.name}, how many sets`} value={pick.qty} after="set" className="w-[104px] max-lg:w-auto max-lg:min-w-[96px] max-lg:flex-1" onChange={(qty) => change({ qty })} />
              <RateText rate={setRate(pick, kind)} unit="set" currency={currency} />
            </div>
          </LineBox>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- the form

/** A new set, or one that is there. */
export function SetForm({ set, ...rest }: Saving & { set: GoodsSet | null }) {
  const { data, error } = useLoaded(`set-${set?.id ?? "new"}`, () => (set === null ? Promise.resolve([]) : blocksOf(set)));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return <SetFields set={set} first={data} {...rest} />;
}

function SetFields({ set, first, currency, busy, setBusy }: Saving & { set: GoodsSet | null; first: SetBlock[] }) {
  const [name, setName] = useState(set?.name ?? "");
  const [retail, setRetail] = useState(set?.retail == null ? "" : amount(set.retail));
  const [wholesale, setWholesale] = useState(set?.wholesale == null ? "" : amount(set.wholesale));
  const [blocks, setBlocks] = useState<SetBlock[]>(first);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const { save, error, setError } = useSaver(setBusy);
  const phone = useIsPhone();
  const facts = setFacts(blocks);
  const gone = (set?.items ?? []).filter((item) => item.gone).map((item) => item.name);

  const submit = () => {
    const read = readSetForm(name, retail, wholesale, blocks);
    if ("mistake" in read) return setError(read.mistake);
    void save(read.form, async (id) => {
      const changed = await addWords(blocks);
      if (changed.size > 0) setBlocks((now) => now.map((block) => ({ ...block, goods: changed.get(block.goods.id) ?? block.goods })));
      return set === null ? addSet(id, read.form) : editSet(id, set, read.form);
    });
  };
  const change = (at: number, next: Partial<SetBlock>) => {
    setError(null);
    setBlocks((now) => now.map((block, index) => (index === at ? { ...block, ...next } : block)));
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
        <TextField label={t("Name of the set")} value={name} maxLength={80} onChange={setName} />
        <div>
          <p className="mb-1.5 font-medium">{t("What is in 1 set")}</p>
          {gone.length > 0 && <p className="mb-2 leading-[1.5] text-text-secondary">{t("No longer in your shop, so not in the set:")}{" "}{[...new Set(gone)].join(", ")}</p>}
          {blocks.length > 0 && (
            <div className={`${BOX} mb-3`}>
              {blocks.map((block, at) => (
                <Block key={`${block.goods.id}-${at}`} block={block} onChange={(next) => change(at, next)} onRemove={() => setBlocks((now) => now.filter((_, index) => index !== at))} />
              ))}
            </div>
          )}
          <AddMore first={blocks.length === 0} label={t("Add another product to this set")}>
            {(close) => (
              <Finder<Goods>
                label={blocks.length === 0 ? t("Product") : t("Another product")}
                autoFocus={blocks.length > 0}
                find={async (query) => (await listGoods({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
                row={(item) => goodsRow(item, item.retail)}
                onPick={(item) => {
                  close();
                  setError(null);
                  setBlocks((now) => [...now, blockOf(item)]);
                }}
                none={t("No product was found.")}
              />
            )}
          </AddMore>
        </div>
        <div className="flex gap-3">
          <NumberField label={t("Retail for 1 set")} value={retail} after={currency} onChange={setRetail} />
          <NumberField label={t("Wholesale for 1 set")} value={wholesale} after={currency} onChange={setWholesale} />
        </div>
        {facts.can.length > 0 && (
          <Lines
            rows={[
              ...(facts.singly === null ? [] : [[facts.pieces === null ? (phone ? t("One by one") : t("The same goods one by one")) : phone ? t("One by one") : t`The same ${amount(facts.pieces)} pieces one by one`, cash(facts.singly, currency)] as const]),
              [phone ? t("Sets in stock") : t("Sets you can sell now"), canText(facts.can)],
            ]}
          />
        )}
        <ErrorLine>{error}</ErrorLine>
        <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
          {busy ? t("Saving…") : set === null ? t("Save set") : t("Save changes")}
        </button>
        {set !== null && (
          <button type="button" disabled={busy} onClick={() => setConfirm(archiveState(set))} className={`${GHOST_BTN} w-full shrink-0 !text-bad`}>
            <Icon name="trash" size={16} />{" "}{t("Remove this set")}
          </button>
        )}
      </form>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

/** One product of the set: its colour, and how many of each size. */
function Block({ block, onChange, onRemove }: { block: SetBlock; onChange: (next: Partial<SetBlock>) => void; onRemove: () => void }) {
  const [writing, setWriting] = useState(false);
  const { goods, colour, qty } = block;
  const styled = isStyle(goods);
  const sizes = blockSizes(block);
  const units = blockUnits(block);
  const fresh = newWords(block);
  const added = [...fresh.colours, ...fresh.sizes];
  const type = (size: string | null, text: string) => onChange({ qty: { ...qty, [size ?? ""]: text } });
  return (
    <fieldset className="min-w-0 border-t border-row-line px-3 pb-3 pt-2.5 first:border-t-0">
      <legend className="sr-only">{goods.name}</legend>
      <div className="flex items-center justify-between gap-3 pb-2">
        <p className="min-w-0 font-medium [overflow-wrap:anywhere]"><Named name={goods.name} colours={coloursOf(goods)} /></p>
        <button type="button" aria-label={t`Remove ${goods.name}`} onClick={onRemove} className="ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text">
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {styled && goods.colours.length > 0 && (
          <span className="block w-[150px] shrink-0 max-lg:w-full">
            <PopMenu
              label={t`Colour of ${goods.name}: ${colour || t("Any colour")}`}
              align="start"
              width={210}
              maxHeight={300}
              triggerClassName="ui-focus flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[9px] border border-input-line bg-input px-3 text-left max-lg:h-11"
              items={[
                { label: t("Any colour"), checked: colour === "", onSelect: () => onChange({ colour: "" }) },
                ...joined(goods.colours, colour === "" ? [] : [colour]).map((word) => ({ label: word, icon: <Dot colour={word} />, checked: word === colour, onSelect: () => onChange({ colour: word }) })),
                { label: t("Write your own"), icon: <Icon name="pencil" size={15} />, onSelect: () => setWriting(true) },
              ]}
            >
              <span className={`flex min-w-0 items-center gap-2 ${colour === "" ? "text-text-secondary" : ""}`}>
                <Dot colour={colour} />
                <span className="truncate">{colour || t("Any colour")}</span>
              </span>
              <Icon name="chevronDown" size={15} className="shrink-0 text-text-secondary" />
            </PopMenu>
          </span>
        )}
        {sizes.map((size) =>
          size === null ? (
            <SmallBox key="" label={t`${goods.name}, how many`} value={qty[""] ?? ""} after={units.length > 1 ? undefined : block.unit} className="w-[116px] max-lg:w-auto max-lg:min-w-[96px] max-lg:flex-1" onChange={(text) => type(null, text)} />
          ) : (
            <span key={size} className="flex w-[58px] flex-col gap-1 text-center text-[12.5px] text-text-secondary">
              <span className="truncate">{size}</span>
              <SmallBox label={t`${goods.name} ${size}, how many`} value={qty[size] ?? ""} placeholder="0" className="w-full text-text [&>input]:text-center !px-1" onChange={(text) => type(size, text)} />
            </span>
          ),
        )}
        {sizes[0] === null && <UnitSeg units={units} value={block.unit} onPick={(unit) => onChange({ unit })} />}
      </div>
      {styled && (writing || goods.sizes.length > 0) && (
        <div className="flex flex-wrap gap-2 pt-2.5">
          {writing && (
            <OwnField
              label={t("Write a colour")}
              maxLength={24}
              onAdd={(word) => {
                onChange({ colour: ownWord(word, goods.colours) });
                setWriting(false);
              }}
            />
          )}
          {goods.sizes.length > 0 && <OwnField label={t("Write a size")} maxLength={12} onAdd={(word) => onChange({ sizes: joined(block.sizes, [ownWord(word, goods.sizes)]) })} />}
        </div>
      )}
      {added.length > 0 && <p className="pt-2 text-[12.5px] leading-[1.45] text-text-secondary">{added.join(", ")} {added.length === 1 ? "is" : "are"}{" "}{t("new. dYna adds")}{" "}{added.length === 1 ? "it" : "them"}{" "}{t("to")}{" "}{goods.name}{" "}{t("too.")}</p>}
    </fieldset>
  );
}

function archiveState(set: GoodsSet): ConfirmState {
  // one id for this question: a second press does not run twice
  const id = crypto.randomUUID();
  return {
    title: t`Remove ${set.name}?`,
    body: t("Only the set goes away. Its products and the old bills stay."),
    confirmLabel: t("Remove"),
    run: async () => {
      try {
        const { card } = await archiveSet(id, set.id);
        stockChanged();
        say(card.saved === null ? t("Saved") : said(card.saved));
        closeDialog();
      } catch (reason) {
        throw new ApiError(businessErrorMessage(reason), 400);
      }
    },
  };
}

// ---------------------------------------------------------------- the Sets tab

export function SetsTab({ leader, phone, query }: { leader: boolean; phone: boolean; query: string }) {
  const { data, error } = useSets(true);
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  const key = query.trim().toLowerCase();
  const rows = data.filter((set) => set.name.toLowerCase().includes(key));
  if (rows.length === 0) {
    return (
      <div className="m-auto flex max-w-[380px] flex-col items-center gap-3.5 pb-16 text-center">
        <IconBox name="box" />
        <p className="leading-[1.5] text-text-secondary">
          {data.length > 0 ? t("No set found.") : leader ? t("No sets yet. A set is some products with one price, like all sizes of a suit.") : t("No sets yet. The owner or a manager makes them.")}
        </p>
        {data.length === 0 && leader && (
          <button type="button" onClick={() => openDialog({ kind: "set-form", set: null })} className={MAIN_BTN}>
            <Icon name="plus" size={16} strokeWidth={2} />{" "}{t("New set")}
          </button>
        )}
      </div>
    );
  }
  const open = (set: GoodsSet) => (leader ? () => openDialog({ kind: "set-form", set }) : undefined);
  if (phone) {
    return (
      <>
        <div className={`${BOX} shrink-0`}>
          {rows.map((set) => {
            const count = set.can.reduce((sum, row) => sum + row.count, 0);
            return (
              <Row
                key={set.id}
                left={<IconBox name="box" />}
                title={<Named name={set.name} colours={setColours(set)} />}
                sub={<>{set.text}<br />{set.can.length === 1 ? t`${amount(count)} ${count === 1 ? "set" : "sets"} can be sold now` : t`Can sell now: ${canText(set.can)}`}</>}
                right={<span className="shrink-0 tabular-nums">{amount(set.retail ?? set.wholesale)}</span>}
                onClick={open(set)}
              />
            );
          })}
        </div>
        {leader && (
          <button type="button" onClick={() => openDialog({ kind: "set-form", set: null })} className={`${GHOST_BTN} shrink-0`}>
            <Icon name="plus" size={16} />{" "}{t("New set")}
          </button>
        )}
      </>
    );
  }
  const number = "px-2.5 py-2 text-right tabular-nums whitespace-nowrap";
  return (
    <div className={`${BOX} shrink-0`}>
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="h-9 border-b border-card-line bg-card-strip text-left text-[12.5px] text-text-secondary [&>th]:font-medium">
            <th scope="col" className="w-[42%] pl-[17px] pr-2.5">{t("Set")}</th>
            <th scope="col" className="px-2.5">{t("Can sell now")}</th>
            <th scope="col" className="px-2.5 text-right">{t("Retail")}</th>
            <th scope="col" className="px-2.5 pr-[17px] text-right">{t("Wholesale")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((set) => (
            <tr key={set.id} onClick={open(set)} className={`h-[43px] border-t border-row-line first:border-t-0 ${leader ? "cursor-pointer transition-colors duration-150 focus-within:bg-card-strip hover:bg-card-strip" : ""}`}>
              <td className="py-2 pl-[17px] pr-2.5 font-medium [overflow-wrap:anywhere]">
                {leader ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      open(set)?.();
                    }}
                    className="text-left outline-none"
                  >
                    <Named name={set.name} colours={setColours(set)} />
                  </button>
                ) : (
                  <Named name={set.name} colours={setColours(set)} />
                )}
                <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">{set.text}</span>
              </td>
              <td className="px-2.5 py-2 [overflow-wrap:anywhere]">{canText(set.can)}</td>
              <td className={number}>{amount(set.retail)}</td>
              <td className={`${number} !pr-[17px]`}>{amount(set.wholesale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
