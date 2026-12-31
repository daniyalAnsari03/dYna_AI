"use client";

import { said, t } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { downloadChatReport } from "@/lib/businessMoney";
import { downloadOrder } from "@/lib/businessOrders";
import type { BillView, ReportView } from "@/lib/businessWork";
import { useBillButtons } from "./BillRow";
import { CardShell } from "./CardContent";
import { ErrorLine } from "./parts";

function wordsOf(view: BillView | ReportView): { mark: "PDF" | "XLS"; sub: string; run: (() => Promise<void>) | null; side: string | null; under: string | null; red: boolean } {
  if (view.type === "report") {
    const excel = view.format === "excel";
    return {
      mark: excel ? "XLS" : "PDF",
      sub: [excel ? "Excel" : "PDF", view.note === null ? null : said(view.note)].filter(Boolean).join(" · "),
      run: () => downloadChatReport(view),
      side: view.rows === undefined ? null : said(`${view.rows} ${view.rows === 1 ? "row" : "rows"}`),
      under: null,
      red: false,
    };
  }
  const { no, paper, total, due, state } = view;
  return {
    mark: "PDF",
    sub: said(view.note ?? ""),
    // the bill of a sale or a return has its own two buttons, Share and Download
    run: paper !== undefined ? () => downloadOrder(paper, no) : null,
    side: total ?? null,
    under: due !== undefined ? t`${due} due` : state === "paid" ? t("Paid") : state === "cancelled" ? t("Cancelled") : null,
    red: due !== undefined || state === "cancelled",
  };
}

/** A file of the chat: a bill, the paper of an order or a price offer, or a report. A card of before the amounts were kept shows none. */
export function FileCard({ view }: { view: BillView | ReportView }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { mark, sub, run, side, under, red } = wordsOf(view);
  const bill = useBillButtons({ no: view.type === "bill" ? view.no : 0, kind: view.title.startsWith("Return") ? "return" : "sale" });
  const save = async () => {
    if (run === null) return;
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={said(view.title)} className="ui-step-in min-w-0">
      <CardShell>
        <div className={`biz-head ${run === null ? "biz-bill" : ""}`}>
          <span aria-hidden="true" className="biz-mark biz-file bg-btn text-btn-text">
            {mark}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="biz-title">{said(view.title)}</h3>
            {sub !== "" && <p className="biz-sub">{sub}</p>}
          </div>
          {side !== null && (
            <div className="biz-side">
              <p className="biz-title">{side}</p>
              {under !== null && <p className={`biz-sub ${red ? "!text-bad" : ""}`}>{under}</p>}
            </div>
          )}
          {run === null ? (
            bill.buttons
          ) : (
            <button type="button" disabled={busy} aria-label={t`Download ${said(view.title)}`} onClick={() => void save()} className="biz-download ui-focus hover:bg-card-strip disabled:opacity-60">
              <Icon name="download" strokeWidth={2} />
              <span>{busy ? t("Making it…") : t("Download")}</span>
            </button>
          )}
        </div>
        {run === null && bill.foot}
        {error !== null && (
          <div className="biz-foot">
            <ErrorLine>{error}</ErrorLine>
          </div>
        )}
      </CardShell>
    </section>
  );
}
