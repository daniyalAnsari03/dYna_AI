"use client";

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
  { key: "open", label: "To check" },
  { key: "seen", label: "Seen" },
  { key: "all", label: "All" },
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
  const people = [{ key: EVERYBODY, label: "Everybody" }, ...(list?.members ?? []).map((item) => ({ key: item.user_id, label: item.name }))];
  return (
    <>
      <Head title="Please check" button={null} onClick={() => undefined} />
      {asks.length > 0 && (
        <section aria-label="Waiting for your OK" className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">Waiting for your OK</h2>
          <div className={BOX}>
            {asks.map((ask) => (
              <Row
                key={ask.id}
                left={<IconBox name="hand" />}
                title={`${ask.name}: ${[ask.limit === null ? "" : `${cash(ask.cut, currency)} (${percentText(ask.percent)}) less`, ask.owed === null ? "" : `to pay ${cash(ask.owed, currency)}`].filter(Boolean).join(", ")}`}
                sub={[ask.person ?? "Without a name", ask.total === null ? "" : `total ${ask.total}`].filter(Boolean).join(", ")}
                right={<span className="flex items-center gap-2 text-[13.5px]"><TimeLeft key={ask.until} seconds={ask.left} /><Chevron /></span>}
                onClick={() => openDialog({ kind: "ask", id: ask.id })}
              />
            ))}
          </div>
        </section>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label="State" value={state} options={STATES} onPick={setState} />
        <Filter label="Time" value={period} options={PERIODS} onPick={setPeriod} />
        {people.length > 1 && <Filter label="Sold by" value={people.some((item) => item.key === member) ? member : EVERYBODY} options={people} onPick={setMember} />}
        {list !== null && list.total > 0 && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            Together {cash(list.cut, currency)} below the normal price
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty icon="check" text={state === "open" ? "Nothing to check. Sales below the normal price will show here." : "No sale found."} button={null} onClick={() => undefined} />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name="sale" />}
                  title={`${row.by}: ${row.cut === null ? "—" : `${cash(row.cut, currency)} less`}`}
                  sub={`Sale ${row.no}, ${dayLabel(row.day)}`}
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
              columns={[{ label: "Sale" }, { label: "Day" }, { label: "Sold by" }, { label: "Customer" }, { label: "Total", number: true }, { label: "Less", number: true }, { label: "Percent", number: true }, { label: "State", number: true }]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  row.by,
                  row.person ?? "Without a name",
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
  if (check.cancelled) return <Pill tone="bad">Cancelled</Pill>;
  if (check.loss !== null) return <Pill tone="bad">Below purchase rate</Pill>;
  if (check.approver !== null) return <Pill>Allowed</Pill>;
  return check.seen_at === null ? null : <Pill>Seen</Pill>;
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
      say(done.first ? "Saved as seen" : `${done.seen_by} has seen it before`);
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
      {check.loss !== null && <p className="font-medium leading-[1.5] text-bad">This sale is {cash(check.loss, currency)} below the purchase rate.</p>}
      <Facts
        rows={[
          ["Day", dayLabel(check.day)],
          ["Sold by", check.by],
          ["Customer", check.person ?? "Without a name"],
          ["Total", cash(check.total, currency)],
          ...(check.cut === null ? [] : [["Below the normal price", `${cash(check.cut, currency)}${check.percent === null ? "" : ` (${percentText(check.percent)})`}`] as [string, string]]),
          ...(check.approver === null ? [] : [["Allowed by", check.approver] as [string, string]]),
          ...(check.cancelled ? [["State", "Cancelled"] as [string, string]] : []),
          ...(seen ? [["Seen by", check.seen_by ?? "—"] as [string, string]] : []),
          ...(check.note === null ? [] : [["Note", check.note] as [string, string]]),
        ]}
      />
      {!seen && (
        <label className="block">
          <span className={LABEL}>Note (if you want)</span>
          <input className="ui-field max-lg:!text-[16px]" value={note} maxLength={300} autoComplete="off" onChange={(event) => setNote(event.target.value)} />
        </label>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="flex shrink-0 justify-end gap-2.5">
        <button type="button" disabled={busy} onClick={() => openDialog({ kind: "sale", no: check.no })} className={`${GHOST_BTN} max-lg:flex-1`}>
          Open the sale
        </button>
        {!seen && (
          <button type="submit" disabled={busy} className={`${MAIN_BTN} max-lg:flex-1`}>
            {busy ? "Saving…" : "Seen"}
          </button>
        )}
      </div>
    </form>
  );
}
