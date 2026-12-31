"use client";

import { t, tAt } from "@/lib/businessWords";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { leads, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged, useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog, say } from "@/lib/businessDialogs";
import { dayLabel, daysAgo, today } from "@/lib/businessSales";
import { closeCheck, listAsks, listChecks, percentText, type AskRow, type Check, type CheckList, type CheckState } from "@/lib/businessWatch";
import { amount, cash } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { AskBody } from "./AskView";
import { Facts } from "./CustomerDialogs";
import { Empty, Filter, Head, Lines, More, PERIODS, PressTable, usePages } from "./listParts";
import { TimeLeft } from "./OkParts";
import { BOX, Chevron, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { LABEL } from "./SetupFields";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** "Please check": sales below the normal price, and who waits for an OK. */

/** Also without the price check: a question about udhaar above the limit is answered here. */
export const watches = (business: MyBusiness) => leads(business);
export const ChecksPage = () => <WithBusiness>{(business) => (watches(business) ? <Checks business={business} /> : <Leave />)}</WithBusiness>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function AskPage() {
  const { id } = useParams<{ id: string }>();
  return <WithBusiness>{(business) => (UUID.test(id) && business.me.role !== "accounts" ? <AskBody id={id} business={business} /> : <Leave />)}</WithBusiness>;
}

const STATES: readonly { key: CheckState; label: string }[] = [
  { key: "open", get label() { return t("To check"); } },
  { key: "seen", get label() { return t("Seen"); } },
  { key: "all", get label() { return t("All"); } },
];
const EVERYBODY = "all";

/** Who waits for an answer; looked at again all the time, because they have ten minutes. */
function useAsks(): AskRow[] {
  const version = useStockVersion();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setTurn((now) => now + 1);
    }, 8000);
    return () => clearInterval(timer);
  }, []);
  return useLoaded(`${version}-${turn}`, listAsks).data?.rows ?? [];
}

function Checks({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const { currency } = business.shop;
  const asks = useAsks();
  const [state, setState] = useState<CheckState>("open");
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("29");
  const [member, setMember] = useState(EVERYBODY);
  const { list, error, more } = usePages<Check, CheckList>(
    `${state}-${period}-${member}`,
    (offset) => listChecks({ state, member: member === EVERYBODY ? null : member, from: daysAgo(Number(period)), to: today(), offset }),
    (row) => row.no,
  );
  const open = (check: Check) => openDialog({ kind: "check", check });
  const people = [{ key: EVERYBODY, label: t("Everybody") }, ...(list?.members ?? []).map((item) => ({ key: item.user_id, label: item.name }))];
  return (
    <>
      <Head title={t("Please check")} button={null} onClick={() => undefined} />
      {asks.length > 0 && (
        <section aria-label={t("Waiting for your OK")} className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">{t("Waiting for your OK")}</h2>
          <div className={BOX}>
            {asks.map((ask) => (
              <Row
                key={ask.id}
                left={<IconBox name="hand" />}
                title={`${ask.name}: ${[ask.limit === null ? "" : t`${cash(ask.cut, currency)} (${percentText(ask.percent)}) less`, ask.owed === null ? "" : t`to pay ${cash(ask.owed, currency)}`].filter(Boolean).join(", ")}`}
                sub={[ask.person ?? t("Without a name"), ask.total === null ? "" : t`total ${ask.total}`].filter(Boolean).join(", ")}
                right={<span className="flex items-center gap-2 text-[13.5px]"><TimeLeft key={ask.until} seconds={ask.left} /><Chevron /></span>}
                onClick={() => openDialog({ kind: "ask", id: ask.id })}
              />
            ))}
          </div>
        </section>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label={t("State")} value={state} options={STATES} onPick={setState} />
        <Filter label={t("Time")} value={period} options={PERIODS} onPick={setPeriod} />
        {people.length > 1 && <Filter label={t("Sold by")} value={people.some((item) => item.key === member) ? member : EVERYBODY} options={people} onPick={setMember} />}
        {list !== null && list.total > 0 && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {t("Together")}{" "}{cash(list.cut, currency)}{" "}{t("below the normal price")}
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty icon="check" text={state === "open" ? t("Nothing to check. Sales below the normal price will show here.") : t("No sale found.")} button={null} onClick={() => undefined} />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name="sale" />}
                  title={`${row.by}: ${row.cut === null ? "—" : t`${cash(row.cut, currency)} less`}`}
                  sub={t`Sale ${row.no}, ${dayLabel(row.day)}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {row.percent === null ? "" : percentText(row.percent)}
                      <Mark check={row} />
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: t("Sale") }, { label: tAt("Day", "list") }, { label: t("Sold by") }, { label: t("Customer") }, { label: t("Total"), number: true }, { label: t("Less"), number: true }, { label: t("Percent"), number: true }, { label: t("State"), number: true }]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  row.by,
                  row.person ?? t("Without a name"),
                  amount(row.total),
                  amount(row.cut),
                  row.percent === null ? "—" : percentText(row.percent),
                  <Mark key="state" check={row} />,
                ],
              }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}

function Mark({ check }: { check: Check }) {
  if (check.cancelled) return <Pill tone="bad">{t("Cancelled")}</Pill>;
  if (check.loss !== null) return <Pill tone="bad">{t("Below purchase rate")}</Pill>;
  if (check.approver !== null) return <Pill>{t("Allowed")}</Pill>;
  return check.seen_at === null ? null : <Pill>{t("Seen")}</Pill>;
}

/** One sale to look at: what was given away, by whom, and "Seen". */
export function CheckDetails({ check, currency, busy, setBusy }: { check: Check; currency: string; busy: boolean; setBusy: (busy: boolean) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const seen = check.seen_at !== null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await closeCheck(check.no, note.trim() || null);
      say(done.first ? t("Saved as seen") : t`${done.seen_by} has seen it before`);
      stockChanged();
      closeDialog();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !seen) void save();
      }}
    >
      {check.loss !== null && <p className="font-medium leading-[1.5] text-bad">{t("This sale is")}{" "}{cash(check.loss, currency)}{" "}{t("below the purchase rate.")}</p>}
      <Facts
        rows={[
          [t("Day"), dayLabel(check.day)],
          [t("Sold by"), check.by],
          [t("Customer"), check.person ?? t("Without a name")],
          [t("Total"), cash(check.total, currency)],
          ...(check.cut === null ? [] : [[t("Below the normal price"), `${cash(check.cut, currency)}${check.percent === null ? "" : ` (${percentText(check.percent)})`}`] as [string, string]]),
          ...(check.approver === null ? [] : [[t("Allowed by"), check.approver] as [string, string]]),
          ...(check.cancelled ? [[t("State"), t("Cancelled")] as [string, string]] : []),
          ...(seen ? [[t("Seen by"), check.seen_by ?? "—"] as [string, string]] : []),
          ...(check.note === null ? [] : [[t("Note"), check.note] as [string, string]]),
        ]}
      />
      {!seen && (
        <label className="block">
          <span className={LABEL}>{t("Note (if you want)")}</span>
          <input className="ui-field max-lg:!text-[16px]" value={note} maxLength={300} autoComplete="off" onChange={(event) => setNote(event.target.value)} />
        </label>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="flex shrink-0 justify-end gap-2.5">
        <button type="button" disabled={busy} onClick={() => openDialog({ kind: "sale", no: check.no })} className={`${GHOST_BTN} max-lg:flex-1`}>
          {t("Open the sale")}
        </button>
        {!seen && (
          <button type="submit" disabled={busy} className={`${MAIN_BTN} max-lg:flex-1`}>
            {busy ? t("Saving…") : t("Seen")}
          </button>
        )}
      </div>
    </form>
  );
}
