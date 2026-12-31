"use client";

import { said, t } from "@/lib/businessWords";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import type { MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { useStockVersion } from "@/lib/businessChats";
import {
  daysFor,
  downloadReport,
  getReport,
  reportsOf,
  TIMES,
  type ReportFormat,
  type ReportName,
  type ReportQuery,
  type Time,
} from "@/lib/businessMoney";
import { today } from "@/lib/businessSales";
import { hasVariants } from "@/lib/businessStyles";
import { useIsPhone } from "@/lib/useIsPhone";
import { DataTable, Tiles } from "./DataView";
import { Empty, Filter, Lines, TOGGLE } from "./listParts";
import { BOX, ErrorLine, TITLE } from "./parts";
import ReportChart from "./ReportChart";
import { DayField } from "./SaleForms";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** Every report with its figures, a chart where it helps, and the same figures as Excel or PDF. */

export const ReportsPage = () => <WithBusiness>{(business) => (reportsOf(business).length > 0 ? <Reports business={business} /> : <Leave />)}</WithBusiness>;

type Choice = { key: string; label: string };
const GROUPS: Partial<Record<ReportName, readonly Choice[]>> = {
  profit: [
    { key: "none", get label() { return t("Total"); } }, { key: "day", get label() { return t("By day"); } }, { key: "month", get label() { return t("By month"); } },
    { key: "product", get label() { return t("By product"); } }, { key: "category", get label() { return t("By category"); } }, { key: "customer", get label() { return t("By customer"); } },
  ],
  sales: [
    { key: "day", get label() { return t("By day"); } }, { key: "month", get label() { return t("By month"); } }, { key: "product", get label() { return t("By product"); } },
    { key: "category", get label() { return t("By category"); } }, { key: "customer", get label() { return t("By customer"); } }, { key: "salesman", get label() { return t("By salesman"); } },
  ],
};
/** Only for a shop with sizes and colours. */
const PARTS: readonly Choice[] = [{ key: "size", get label() { return t("By size"); } }, { key: "colour", get label() { return t("By colour"); } }, { key: "part", get label() { return t("By size and colour"); } }];
const SIZED: Partial<Record<ReportName, readonly Choice[]>> = { profit: PARTS, sales: [...PARTS, { key: "set", get label() { return t("By set"); } }] };
const DUES: readonly Choice[] = [{ key: "collect", get label() { return t("Customers have to pay you"); } }, { key: "pay", get label() { return t("You have to pay suppliers"); } }];
const AGES: readonly Choice[] = [{ key: "0", get label() { return t("Any age"); } }, { key: "30", get label() { return t("Older than 30 days"); } }, { key: "60", get label() { return t("Older than 60 days"); } }];
const STOCK: readonly Choice[] = [{ key: "value", get label() { return t("Value of stock"); } }, { key: "not_selling", get label() { return t("Not selling"); } }, { key: "running_out", get label() { return t("Finishing soon"); } }];
const WAITS: Record<string, readonly Choice[]> = {
  not_selling: [{ key: "30", get label() { return t("For 30 days"); } }, { key: "60", get label() { return t("For 60 days"); } }, { key: "90", get label() { return t("For 90 days"); } }],
  running_out: [{ key: "7", get label() { return t("Within 7 days"); } }, { key: "14", get label() { return t("Within 14 days"); } }, { key: "30", get label() { return t("Within 30 days"); } }],
};

function Reports({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const reports = reportsOf(business);
  const params = useSearchParams();
  const wanted = params.get("report");
  const [name, setName] = useState<ReportName>(() => reports.find((item) => item.key === wanted)?.key ?? reports[0]!.key);
  const [time, setTime] = useState<Time>("month");
  const [own, setOwn] = useState(() => daysFor("month"));
  const [group, setGroup] = useState<Partial<Record<ReportName, string>>>({});
  const [dues, setDues] = useState(params.get("dues") === "pay" ? "pay" : "collect");
  const [age, setAge] = useState("0");
  const [stock, setStock] = useState("value");
  const [wait, setWait] = useState<Record<string, string>>({ not_selling: "60", running_out: "14" });
  const [member, setMember] = useState("");

  // a person chosen in one report does not empty another one
  const pick = (next: ReportName) => {
    setName(next);
    setMember("");
  };
  const days = time === "own" ? own : daysFor(time);
  const wrongDays = days.from === "" || days.to === "" || days.from > days.to;
  const groups = GROUPS[name] && [...GROUPS[name], ...(hasVariants(business) ? SIZED[name] ?? [] : [])];
  const by = group[name] ?? groups?.[0]?.key ?? "";
  const timed = name !== "dues" && name !== "stock";
  const query: ReportQuery =
    name === "dues" ? { kind: dues, days: age }
      : name === "stock" ? { kind: stock, days: wait[stock] ?? "60" }
        : { ...days, ...(groups === undefined ? {} : { group: by }), ...((name === "changes" || name === "people") && member !== "" ? { member } : {}) };

  return (
    <>
      <h1 className={`${TITLE} shrink-0 max-lg:sr-only`}>{t("Reports")}</h1>
      {!phone && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {reports.map((item) => (
            <button key={item.key} type="button" aria-pressed={item.key === name} onClick={() => pick(item.key)} className={`${TOGGLE} ${item.key === name ? "!bg-sel" : ""}`}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        {phone && <Filter label={t("Report")} value={name} options={reports} onPick={pick} />}
        {timed && <Filter label={t("Time")} value={time} options={TIMES} onPick={setTime} />}
        {groups !== undefined && <Filter label={t("Show by")} value={by} options={groups} onPick={(key) => setGroup((now) => ({ ...now, [name]: key }))} />}
        {name === "dues" && (
          <>
            <Filter label={t("Money")} value={dues} options={DUES} onPick={setDues} />
            <Filter label={t("Age")} value={age} options={AGES} onPick={setAge} />
          </>
        )}
        {name === "stock" && <Filter label={t("Question")} value={stock} options={STOCK} onPick={setStock} />}
        {name === "stock" && WAITS[stock] !== undefined && (
          <Filter label={t("Days")} value={wait[stock]!} options={WAITS[stock]} onPick={(key) => setWait((now) => ({ ...now, [stock]: key }))} />
        )}
      </div>
      {timed && time === "own" && (
        <div className="flex max-w-[440px] shrink-0 gap-3">
          <DayField label={t("From")} value={own.from} max={today()} onChange={(from) => setOwn((now) => ({ ...now, from }))} />
          <DayField label={t("To")} value={own.to} max={today()} onChange={(to) => setOwn((now) => ({ ...now, to }))} />
        </div>
      )}
      {timed && wrongDays ? (
        <p className="leading-[1.5] text-text-secondary">{t("Choose a first and a last day.")}</p>
      ) : (
        <Shown name={name} query={query} member={member} onMember={setMember} />
      )}
    </>
  );
}

function Shown({ name, query, member, onMember }: { name: ReportName; query: ReportQuery; member: string; onMember: (name: string) => void }) {
  const version = useStockVersion();
  const key = JSON.stringify([name, query, version]);
  const { data, error } = useLoaded(key, async () => ({ key, ...(await getReport(name, query)) }));
  if (data === null) return error === null ? <Lines /> : <ErrorLine>{error}</ErrorLine>;
  const { report, team } = data;
  // the report before stays until the new one is there, but it cannot be downloaded under a new name
  const old = data.key !== key;
  const empty = report.rows.length === 0;
  return (
    <section aria-label={said(report.title)} aria-busy={old} className={`flex min-w-0 shrink-0 flex-col gap-[18px] transition-opacity duration-150 max-lg:gap-3.5 ${old && error === null ? "opacity-60" : ""}`}>
      <ErrorLine>{error}</ErrorLine>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="mr-auto min-w-0 font-medium max-lg:basis-full">
          {said(report.title)}
          <span className="ml-2 font-normal text-text-secondary">{said(report.note)}</span>
        </h2>
        {team !== undefined && team.length > 1 && (
          <Filter label={t("Person")} value={team.includes(member) ? member : ""} options={[{ key: "", label: t("Everybody") }, ...team.map((person) => ({ key: person, label: person }))]} onPick={onMember} />
        )}
        {!empty && <Files disabled={old} onSave={(format) => downloadReport(name, query, `${report.title}, ${report.note}`, format)} />}
      </div>
      {report.tiles.length > 0 && !empty && <Tiles tiles={report.tiles} />}
      {report.chart !== null && <ReportChart chart={report.chart} />}
      {empty ? (
        <Empty icon="chart" text={EMPTY[name]} button={null} onClick={() => undefined} />
      ) : (
        <div className={BOX}>
          <DataTable columns={report.columns} rows={report.rows} label={report.title} />
          {report.total > report.rows.length && (
            <p className="border-t border-row-line px-[17px] py-2.5 text-[12.5px] text-text-secondary">
              {report.rows.length}{" "}{t("of")}{" "}{report.total}{" "}{t("are shown")}
            </p>
          )}
        </div>
      )}
      <Remarks lines={report.remarks} />
    </section>
  );
}

const EMPTY: Record<ReportName, string> = {
  get profit() { return t("No sales or expenses in these days."); },
  get sales() { return t("No sales in these days."); },
  get dues() { return t("No money is pending here."); },
  get stock() { return t("No product found."); },
  get money() { return t("No money came in or went out in these days."); },
  get people() { return t("Nobody sold anything in these days."); },
  get changes() { return t("No changes in these days."); },
};

const Remarks = ({ lines }: { lines: readonly string[] }) =>
  lines.length === 0 ? null : (
    <div className="flex flex-col gap-1 px-0.5 text-[12.5px] leading-[1.5] text-text-secondary">
      {lines.map((line) => (
        <p key={line}>{said(line)}</p>
      ))}
    </div>
  );

function Files({ disabled, onSave }: { disabled: boolean; onSave: (format: ReportFormat) => Promise<void> }) {
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async (format: ReportFormat) => {
    setBusy(format);
    setError(null);
    try {
      await onSave(format);
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {(["excel", "pdf"] as const).map((format) => (
        <button key={format} type="button" disabled={disabled || busy !== null} onClick={() => void save(format)} className={TOGGLE}>
          <Icon name="download" size={15} /> {busy === format ? t("Making it…") : format === "excel" ? "Excel" : "PDF"}
        </button>
      ))}
      <ErrorLine>{error}</ErrorLine>
    </>
  );
}
