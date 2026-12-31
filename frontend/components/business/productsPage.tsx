"use client";

import { t } from "@/lib/businessWords";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { leads, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { baseUnit, costText, hasVariants, isStyle, listGoods, stockOf, styleMark, styleText, type Goods, type GoodsList } from "@/lib/businessStyles";
import { amount, downloadProducts, listProducts } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row, TITLE } from "./parts";
import { SetsTab } from "./SetForms";
import { Shades } from "./DataView";
import { Seg } from "./variantParts";
import { Leave, WithBusiness } from "./WithBusiness";

export const ProductsPage = () => (
  <WithBusiness>{(business) => (business.me.role === "accounts" ? <Leave /> : <Products business={business} />)}</WithBusiness>
);

/** The key of the list without any search or filter. */
const WHOLE = JSON.stringify(["all", "", null]);

type Wanted = { filter: "all" | "low"; query: string; category: string | null };

/** The list for one search; "more" adds the next page below. styles: one row for all sizes and colours of a product. */
function useProducts(wanted: Wanted, styles: boolean) {
  const version = useStockVersion();
  const [state, setState] = useState<{ key: string; list: GoodsList } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const pages = useRef(1);
  const { filter, query, category } = wanted;
  const key = JSON.stringify([filter, query, category]);
  const read: (query: Wanted & { offset: number }) => Promise<GoodsList> = styles ? listGoods : listProducts;

  useEffect(() => {
    const load = async () => {
      turn.current += 1;
      const mine = turn.current;
      try {
        const list = await read({ filter, query, category, offset: 0 });
        if (mine !== turn.current) return;
        setState({ key, list });
        setError(null);
      } catch (reason) {
        if (mine === turn.current) setError(businessErrorMessage(reason));
      }
    };
    void load();
    // a list that was opened further stays as long as it is
    const again = () => {
      if (pages.current === 1) void load();
    };
    pages.current = 1;
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
      turn.current += 1;
    };
  }, [filter, query, category, key, version, read]);

  const more = async () => {
    if (state === null) return;
    const mine = turn.current;
    try {
      const next = await read({ ...wanted, offset: state.list.rows.length });
      if (mine !== turn.current) return;
      pages.current += 1;
      const have = new Set(state.list.rows.map((row) => row.id));
      setState({ key, list: { ...next, rows: [...state.list.rows, ...next.rows.filter((row) => !have.has(row.id))] } });
    } catch (reason) {
      if (mine === turn.current) setError(businessErrorMessage(reason));
    }
  };
  // while a new list loads, the one before stays on the screen
  return { list: state?.list ?? null, whole: state?.key === WHOLE, error, more };
}

function Products({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const leader = leads(business);
  const variants = hasVariants(business);
  const [tab, setTab] = useState<"products" | "sets">("products");
  const sets = variants && tab === "sets";
  const startLow = useSearchParams().get("filter") === "low";
  const [low, setLow] = useState(startLow);
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { list, whole, error, more } = useProducts({ filter: low ? "low" : "all", query, category }, variants);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const save = async () => {
    setExporting(true);
    setProblem(null);
    try {
      await downloadProducts();
    } catch (reason) {
      setProblem(businessErrorMessage(reason));
    } finally {
      setExporting(false);
    }
  };

  const empty = list !== null && list.total === 0;
  const nothingYet = empty && whole;
  const toggle = `${GHOST_BTN} max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]`;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 max-lg:sr-only">
        <h1 className={`${TITLE} mr-auto`}>{t("Products & stock")}</h1>
        {!phone && !nothingYet && (
          <button type="button" disabled={exporting} onClick={() => void save()} className={`${GHOST_BTN} !px-4`}>
            <Icon name="file" size={16} /> {exporting ? t("Making file…") : t("Get Excel file")}
          </button>
        )}
        {!phone && leader && (
          <>
            <button type="button" onClick={() => openDialog({ kind: "import" })} className={`${GHOST_BTN} !px-4`}>
              <Icon name="download" size={16} />{" "}{t("Add from Excel")}
            </button>
            {variants && !nothingYet && (
              <button type="button" onClick={() => openDialog({ kind: "set-form", set: null })} className={`${sets ? MAIN_BTN : GHOST_BTN} !px-4 ${sets ? "order-last" : ""}`}>
                <Icon name="plus" size={16} strokeWidth={sets ? 2 : undefined} />{" "}{t("New set")}
              </button>
            )}
            <button type="button" onClick={() => openDialog({ kind: "form", product: null })} className={`${sets ? GHOST_BTN : MAIN_BTN} !px-4`}>
              <Icon name="plus" size={16} strokeWidth={sets ? undefined : 2} />{" "}{t("Add product")}
            </button>
          </>
        )}
      </div>

      {!nothingYet && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <label className="relative min-w-[200px] flex-1 max-lg:basis-full">
            <span className="sr-only">{sets ? t("Search sets") : t("Search products")}</span>
            <Icon name="search" size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={typed}
              maxLength={100}
              autoComplete="off"
              placeholder={sets ? t("Search sets") : t("Search products")}
              onChange={(event) => setTyped(event.target.value)}
              className="ui-field h-[43px] !rounded-[11px] !py-0 !pl-[42px] !text-[14px] max-lg:!rounded-[22px] max-lg:!text-[16px] [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
          {variants && <Seg label={t("Products or sets")} value={tab} onPick={setTab} items={[{ key: "products", label: t("Products") }, { key: "sets", label: t("Sets") }]} className="w-[210px] max-lg:w-full" />}
          {!sets && (list?.categories.length ?? 0) > 0 && (
            <PopMenu
              label={t`Category: ${category ?? t("All categories")}`}
              width={220}
              maxHeight={340}
              triggerClassName={`ui-focus ${toggle}`}
              items={[
                { label: t("All categories"), checked: category === null, onSelect: () => setCategory(null) },
                ...list!.categories.map((name) => ({ label: name, checked: name === category, onSelect: () => setCategory(name) })),
              ]}
            >
              <span className="max-w-[160px] truncate">{category ?? t("All categories")}</span>
              <Icon name="chevronDown" size={14} />
            </PopMenu>
          )}
          {!sets && <button type="button" aria-pressed={low} onClick={() => setLow((now) => !now)} className={`${toggle} ${low ? "!bg-sel" : ""}`}>
            {low && <Icon name="check" size={15} strokeWidth={2} />}
            {t("Low stock")}
          </button>}
        </div>
      )}
      <ErrorLine>{problem ?? error}</ErrorLine>

      {sets && !nothingYet ? (
        <SetsTab leader={leader} phone={phone} query={query} />
      ) : list === null ? (
        error === null && <Lines />
      ) : empty ? (
        <Empty first={nothingYet} leader={leader} low={low && query === "" && category === null} />
      ) : (
        <>
          {phone ? <PhoneList rows={list.rows} /> : <DeskTable rows={list.rows} />}
          {list.rows.length < list.total && (
            <button type="button" onClick={() => void more()} className={`${GHOST_BTN} shrink-0 self-center`}>
              {t("Show more")}
            </button>
          )}
          {phone && (
            <button type="button" disabled={exporting} onClick={() => void save()} className={`${GHOST_BTN} shrink-0`}>
              <Icon name="file" size={17} /> {exporting ? t("Making file…") : t("Get Excel file")}
            </button>
          )}
        </>
      )}
    </>
  );
}

const open = (row: Goods) => openDialog(isStyle(row) ? { kind: "style", style: row } : { kind: "product", product: row });

/** What a row says, for a product and for one in sizes and colours. */
const about = (row: Goods) =>
  isStyle(row)
    ? { sub: styleText(row), unit: baseUnit(row), stock: stockOf(row), mark: styleMark(row) }
    : { sub: null, unit: row.base_unit, stock: row.stock, mark: row.state === "ok" ? null : row.state === "out" ? t("Out") : t("Low") };

const coloursIn = (row: Goods): string[] => (isStyle(row) ? row.colours : row.colour ? [row.colour] : []);
/** The name with the boxes of its colours. */
const WithColours = ({ row }: { row: Goods }) => {
  const colours = coloursIn(row);
  return colours.length === 0 ? <>{row.name}</> : (
    <span className="flex items-center gap-2">
      <span className="min-w-0">{row.name}</span>
      <Shades colours={colours} />
    </span>
  );
};

function DeskTable({ rows }: { rows: Goods[] }) {
  // a role that may not see purchase rates gets none from the server
  const costs = rows.some((row) => row.cost !== undefined);
  const number = "px-2.5 py-2 text-right tabular-nums whitespace-nowrap";
  return (
    <div className={BOX}>
      <div className="chat-scrollbar overflow-x-auto">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="h-9 border-b border-card-line bg-card-strip text-left text-[12.5px] text-text-secondary [&>th]:font-medium">
              <th scope="col" className="w-[25%] pl-[17px] pr-2.5">{t("Product")}</th>
              <th scope="col" className="w-[17%] px-2.5">{t("Category")}</th>
              <th scope="col" className="px-2.5 text-right">{t("In stock")}</th>
              {costs && <th scope="col" className="px-2.5 text-right">{t("Purchase rate")}</th>}
              <th scope="col" className="px-2.5 text-right">{t("Retail rate")}</th>
              <th scope="col" className="px-2.5 text-right">{t("Wholesale rate")}</th>
              <th scope="col" className="w-[86px]"><span className="sr-only">{t("State")}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { sub, unit, stock, mark } = about(row);
              return (
              <tr
                key={row.id}
                onClick={() => open(row)}
                className="h-[43px] cursor-pointer border-t border-row-line transition-colors duration-150 first:border-t-0 focus-within:bg-card-strip hover:bg-card-strip"
              >
                <td className="py-2 pl-[17px] pr-2.5 font-medium [overflow-wrap:anywhere]">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      open(row);
                    }}
                    className="text-left outline-none"
                  >
                    <WithColours row={row} />
                    {sub !== null && <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">{sub}</span>}
                  </button>
                </td>
                <td className="px-2.5 py-2 text-text-secondary [overflow-wrap:anywhere]">{row.category ?? "—"}</td>
                <td className={number}>
                  {amount(stock)}
                  {unit !== "piece" && <span className="ml-1 text-text-secondary">{unit}</span>}
                </td>
                {costs && <td className={`${number} text-text-secondary`}>{costText(isStyle(row) ? row : { rows: [row] })}</td>}
                <td className={number}>{amount(row.retail)}</td>
                <td className={number}>{amount(row.wholesale)}</td>
                <td className="py-2 pr-[17px] text-right">{mark !== null && <Pill tone="bad">{mark}</Pill>}</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PhoneList({ rows }: { rows: Goods[] }) {
  return (
    <div className={`${BOX} shrink-0`}>
      {rows.map((row) => {
        const { sub, unit, stock, mark } = about(row);
        const left = t`${amount(stock)}${unit === "piece" && sub === null ? "" : ` ${unit}`} left`;
        return (
          <Row
            key={row.id}
            left={<IconBox name="box" />}
            title={<WithColours row={row} />}
            sub={sub === null ? left : <>{sub}<br />{left}</>}
            right={
              <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                {amount(row.retail ?? row.wholesale)}
                {mark !== null && <Pill tone="bad">{mark}</Pill>}
              </span>
            }
            onClick={() => open(row)}
          />
        );
      })}
    </div>
  );
}

function Empty({ first, leader, low }: { first: boolean; leader: boolean; low: boolean }) {
  return (
    <div className="m-auto flex max-w-[380px] flex-col items-center gap-3.5 pb-16 text-center">
      <IconBox name="box" />
      <p className="leading-[1.5] text-text-secondary">
        {first
          ? leader
            ? t("No products yet. Add them one by one, or bring your whole list from Excel.")
            : t("No products yet. The owner or a manager adds them.")
          : low
            ? t("Nothing is almost finished.")
            : t("No product found.")}
      </p>
      {first && leader && (
        <div className="flex gap-2.5">
          <button type="button" onClick={() => openDialog({ kind: "import" })} className={GHOST_BTN}>
            {t("Add from Excel")}
          </button>
          <button type="button" onClick={() => openDialog({ kind: "form", product: null })} className={MAIN_BTN}>
            {t("Add product")}
          </button>
        </div>
      )}
    </div>
  );
}

function Lines() {
  return (
    <DelayedSkeleton>
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-9 w-full !rounded-[14px]" />
        <Skeleton className="h-[220px] w-full !rounded-[14px]" />
      </div>
    </DelayedSkeleton>
  );
}
