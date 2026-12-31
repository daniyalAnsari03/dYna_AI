"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import { leads, whenText, type MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import {
  hasExpiry,
  hasPlaces,
  leftText,
  listExpiry,
  listMoves,
  listPlaceGoods,
  listPlaces,
  type ExpiryList,
  type ExpiryRow,
  type Place,
  type PlaceGoods,
  type PlaceMove,
  type PlaceStock,
} from "@/lib/businessPlaces";
import { dayLabel, type Page } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { Named } from "./DataView";
import { DataTable } from "./DataView";
import { Bar, Empty, Filter, Head, Lines, More, PressTable, TOGGLE, usePages } from "./listParts";
import { BOX, ErrorLine, IconBox, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** Where the goods lie, and which of them expire. */

export const PlacesPage = () => <WithBusiness>{(business) => (hasPlaces(business) ? <Places business={business} /> : <Leave />)}</WithBusiness>;

const MOVES = "moves";

function Places({ business }: { business: MyBusiness }) {
  const leader = leads(business);
  const { data, error } = useLoaded(`places-${useStockVersion()}`, listPlaces);
  const [picked, setPicked] = useState<string | null>(null);
  const places = data?.rows ?? [];
  const place = places.find((item) => item.id === picked) ?? places[0];
  const several = places.length > 1;
  const tab = (key: string, label: string, on: boolean) => (
    <button key={key} type="button" aria-pressed={on} onClick={() => setPicked(key)} className={`${TOGGLE} max-w-full ${on ? "!bg-sel" : ""}`}>
      <span className="truncate">{label}</span>
    </button>
  );
  const moves = several && leader && picked === MOVES;
  return (
    <>
      <Head
        title={t("Godown / branches")}
        button={leader && data !== null ? (several ? t("Move goods") : t("New place")) : null}
        onClick={() => openDialog(several ? { kind: "move-goods", product: null, from: moves ? null : (place?.id ?? null) } : { kind: "place-form", place: null })}
      />
      <Bar>
        {several && places.map((item) => tab(item.id, item.name, !moves && item.id === place?.id))}
        {several && leader && tab(MOVES, t("Moves"), moves)}
        {leader && several && (
          <span className="ml-auto flex gap-2.5 max-lg:ml-0">
            {!moves && place !== undefined && (
              <button type="button" onClick={() => openDialog({ kind: "place-form", place })} className={TOGGLE}>
                {t("Change place")}
              </button>
            )}
            <button type="button" onClick={() => openDialog({ kind: "place-form", place: null })} className={`${TOGGLE} max-lg:hidden`}>
              {t("New place")}
            </button>
          </span>
        )}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {place === undefined ? (
        error === null && <Lines />
      ) : !several ? (
        <Empty
          icon="shop"
          text={leader ? t("All goods are in your shop. Add a godown or branch to move goods there.") : t("All goods are in your shop. The owner or a manager can add a godown.")}
          button={leader ? t("New place") : null}
          onClick={() => openDialog({ kind: "place-form", place: null })}
        />
      ) : moves ? (
        <Moves />
      ) : (
        <Goods key={place.id} place={place} />
      )}
    </>
  );
}

function Goods({ place }: { place: Place }) {
  const phone = useIsPhone();
  const { list, error, more } = usePages<PlaceGoods, PlaceStock>(place.id, (offset) => listPlaceGoods(place.id, "", offset), (row) => row.product_id);
  const open = (row: PlaceGoods) => openDialog({ kind: "goods", product: { id: row.product_id, name: row.name, base_unit: row.base_unit } });
  const text = (value: number, unit: string) => `${amount(value)} ${unit}`;
  return (
    <>
      {place.main && <p className="text-[13px] leading-[1.45] text-text-secondary">{t("You buy, sell and count goods here. Other places only keep them.")}</p>}
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty icon="box" text={t`Nothing is in ${place.name}.`} button={null} onClick={() => undefined} />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.product_id}
                  left={<IconBox name="box" />}
                  title={<Named name={row.name} />}
                  sub={t`${text(row.stock, row.base_unit)} in all`}
                  right={<span className="shrink-0 tabular-nums">{text(row.qty, row.base_unit)}</span>}
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: t("Product") }, { label: t`In ${place.name}`, number: true }, { label: t("Stock in all"), number: true }]}
              rows={list.rows.map((row) => ({ key: row.product_id, open: () => open(row), cells: [<Named key="name" name={row.name} />, text(row.qty, row.base_unit), text(row.stock, row.base_unit)] }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}

function Moves() {
  const phone = useIsPhone();
  const { list, error, more } = usePages<PlaceMove, Page<PlaceMove>>(MOVES, listMoves, (row) => `${row.at}-${row.name}-${row.from}`);
  return (
    <>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty icon="truck" text={t("No goods were moved yet.")} button={null} onClick={() => undefined} />
      ) : (
        <>
          <div className={`${BOX} shrink-0`}>
            {phone ? (
              list.rows.map((row, index) => (
                <Row key={index} title={<Named name={row.name} />} sub={t`${row.from} to ${row.to}, ${whenText(row.at)}, ${row.by}`} right={<span className="shrink-0 tabular-nums">{amount(row.qty)} {row.unit}</span>} />
              ))
            ) : (
              <DataTable
                label={t("Moves")}
                columns={[{ label: t("Product"), number: false }, { label: t("Quantity"), number: true }, { label: t("From"), number: false }, { label: t("To"), number: false }, { label: t("When"), number: false }, { label: t("By"), number: false }]}
                rows={list.rows.map((row) => [row.name, `${amount(row.qty)} ${row.unit}`, row.from, row.to, whenText(row.at), row.by])}
              />
            )}
          </div>
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------- expiry

export const ExpiryPage = () => <WithBusiness>{(business) => (hasExpiry(business) ? <Expiry business={business} /> : <Leave />)}</WithBusiness>;

const SPANS = [
  { key: "0", get label() { return t("Expired now"); } },
  { key: "30", get label() { return t("Next 30 days"); } },
  { key: "90", get label() { return t("Next 90 days"); } },
  { key: "365", get label() { return t("Next 12 months"); } },
] as const;

function Expiry({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const leader = leads(business);
  const [span, setSpan] = useState<(typeof SPANS)[number]["key"]>("30");
  const { list, error, more } = usePages<ExpiryRow, ExpiryList>(span, (offset) => listExpiry(Number(span), offset), (row) => `${row.product_id}-${row.expiry}-${row.purchase_no ?? row.qty}`);
  const state = (row: ExpiryRow) => (row.days_left < 0 ? <Pill tone="bad">{t("Expired")}</Pill> : null);
  const quantity = (row: ExpiryRow) => `${amount(row.qty)} ${row.base_unit}`;
  const open = (row: ExpiryRow) => (row.purchase_no === undefined ? undefined : () => openDialog({ kind: "purchase", no: row.purchase_no! }));
  return (
    <>
      <Head title={t("Expiry dates")} button={null} onClick={() => undefined} />
      <Bar>
        <Filter label={t("Time")} value={span} options={SPANS} onPick={setSpan} />
        {list !== null && list.expired > 0 && <p className="text-[13px] text-text-secondary">{list.expired === 1 ? t("1 is expired") : t`${list.expired} are expired`}</p>}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="clock"
          text={span === "0" ? t("Nothing is expired.") : t`Nothing expires in these days. The date comes from the supplier bill${leader ? t(": write it there next to the product") : ""}.`}
          button={null}
          onClick={() => undefined}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row, index) => (
                <Row
                  key={index}
                  left={<IconBox name="clock" />}
                  title={<Named name={row.name} />}
                  sub={`${dayLabel(row.expiry)}, ${leftText(row.days_left)}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {quantity(row)}
                      {state(row)}
                    </span>
                  }
                  onClick={open(row)}
                />
              ))}
            </div>
          ) : leader ? (
            <PressTable
              columns={[{ label: t("Product") }, { label: t("Good until") }, { label: t("Left") }, { label: t("Quantity"), number: true }, { label: t("Purchase cost"), number: true }, { label: t("Supplier") }, { label: t("State"), number: true }]}
              rows={list.rows.map((row, index) => ({
                key: index,
                open: open(row) ?? (() => undefined),
                cells: [<Named key="name" name={row.name} />, <span key="day" className="whitespace-nowrap">{dayLabel(row.expiry)}</span>, leftText(row.days_left), quantity(row), amount(row.value), row.supplier ?? "—", state(row)],
              }))}
            />
          ) : (
            <div className={`${BOX} shrink-0`}>
              <DataTable
                label={t("Goods that expire")}
                columns={[{ label: t("Product"), number: false }, { label: t("Good until"), number: false }, { label: t("Left"), number: false }, { label: t("Quantity"), number: true }]}
                rows={list.rows.map((row) => [row.name, dayLabel(row.expiry), leftText(row.days_left), quantity(row)])}
              />
            </div>
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
          {leader && (
            <p className="text-[12.5px] leading-[1.45] text-text-secondary">
              {t("Did you throw goods away? Open the product, press Add stock, choose Expired.")}
            </p>
          )}
        </>
      )}
    </>
  );
}
