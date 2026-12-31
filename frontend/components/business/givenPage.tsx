"use client";

import { t } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import { openDialog } from "@/lib/businessDialogs";
import { awayText, givenText, givesGoods, listGiven, moveText, type Given, type GivenList } from "@/lib/businessGiven";
import { dayLabel } from "@/lib/businessSales";
import { useIsPhone } from "@/lib/useIsPhone";
import { Named } from "./DataView";
import { Bar, Empty, Filter, Head, Lines, More, PressTable, usePages } from "./listParts";
import { BOX, ErrorLine, GHOST_BTN } from "./parts";
import { Leave, WithBusiness } from "./WithBusiness";

/** Which shop has goods of this shop to show, and what became of them. */

export const GivenPage = () => <WithBusiness>{(business) => (givesGoods(business) ? <GivenGoods /> : <Leave />)}</WithBusiness>;

const STATES = [
  { key: "open", get label() { return t("With other shops"); } },
  { key: "done", get label() { return t("Finished"); } },
] as const;
const SMALL = `${GHOST_BTN} !h-9 !px-3.5 max-lg:!h-11`;

const give = () => openDialog({ kind: "give-goods" });
/** Sold and Came back; a press on them does not open the row. */
function Ends({ row, wide = false }: { row: Given; wide?: boolean }) {
  const button = (label: string, kind: "given-sold" | "given-back") => (
    <button
      type="button"
      aria-label={`${label}: ${row.name}, ${row.person}`}
      onClick={(event) => {
        event.stopPropagation();
        openDialog({ kind, row });
      }}
      className={`${SMALL} ${wide ? "flex-1" : ""}`}
    >
      {label}
    </button>
  );
  return (
    <span className={`flex gap-2 ${wide ? "" : "justify-end"}`}>
      {button(t("Sold"), "given-sold")}
      {button(t("Came back"), "given-back")}
    </span>
  );
}
/** The note stands under the shop, so nobody has to open the row for it. */
const Shop = ({ row }: { row: Given }) => (
  <>
    {row.person}
    {row.note !== null && <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">{row.note}</span>}
  </>
);

function GivenGoods() {
  const phone = useIsPhone();
  const [state, setState] = useState<(typeof STATES)[number]["key"]>("open");
  const { list, shown, error, more } = usePages<Given, GivenList>(state, (offset) => listGiven(state, offset), (row) => row.id);
  const open = (row: Given) => openDialog({ kind: "given", row });
  const quantity = (row: Given) => givenText(row, row.left > 0 ? row.left : row.base_qty);
  const end = (row: Given): ReactNode => (row.left > 0 ? <Ends row={row} /> : <span className="whitespace-normal">{row.moves.map((move) => moveText(row, move)).join("; ")}</span>);
  return (
    <>
      <Head title={t("Goods given to show")} button={t("Give goods")} onClick={give} />
      <Bar>
        <Filter label={t("Show")} value={state} options={STATES} onPick={setState} />
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {list === null || shown !== state ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="share"
          text={state === "open" ? t("No other shop has your goods now. When a shop takes goods to show a customer, write it here.") : t("Nothing is finished yet.")}
          button={state === "open" ? t("Give goods") : null}
          onClick={give}
        />
      ) : (
        <>
          {state === "open" && (
            <div className={`${BOX} shrink-0 px-[17px] py-3.5`}>
              <p className="text-[13px] text-text-secondary">{t("Still with")}{" "}{list.shops === 1 ? "1 shop" : t`${list.shops} shops`}</p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums [overflow-wrap:anywhere]">{awayText(list.away)}</p>
              <p className="mt-1 text-[12.5px] leading-[1.45] text-text-secondary">{t("These goods are still yours. You cannot sell them to somebody else until they come back.")}</p>
            </div>
          )}
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <div key={row.id} className="flex flex-col gap-3 border-t border-row-line px-4 py-3.5 first:border-t-0">
                  <button type="button" onClick={() => open(row)} className="ui-focus flex items-start justify-between gap-3 rounded text-left">
                    <span className="min-w-0">
                      <span className="block font-medium [overflow-wrap:anywhere]">{row.person}</span>
                      <span className="mt-0.5 block text-[13.5px] text-text-secondary">
                        <Named name={row.name} />
                      </span>
                      {row.note !== null && <span className="mt-0.5 block text-[13px] text-text-secondary [overflow-wrap:anywhere]">{row.note}</span>}
                    </span>
                    <span className="shrink-0 text-right text-[14px] tabular-nums">
                      {quantity(row)}
                      <span className="mt-0.5 block text-[12.5px] text-text-secondary">{dayLabel(row.day)}</span>
                    </span>
                  </button>
                  {row.left > 0 ? <Ends row={row} wide /> : <p className="text-[13px] text-text-secondary">{end(row)}</p>}
                </div>
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: t("Shop") }, { label: t("Product") }, { label: t("Quantity"), number: true }, { label: t("Given on") }, state === "open" ? { label: t("State"), number: true } : { label: t("What happened") }]}
              rows={list.rows.map((row) => ({
                key: row.id,
                open: () => open(row),
                cells: [<Shop key="shop" row={row} />, <Named key="goods" name={row.name} />, quantity(row), <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>, end(row)],
              }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}
