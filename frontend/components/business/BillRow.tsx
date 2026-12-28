"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { billFile } from "@/lib/businessSales";
import type { ShownCard } from "@/lib/businessWork";
import { canShareFiles, saveFile, shareFile } from "@/lib/nativeApp";
import { ErrorLine } from "./parts";

const never = () => () => undefined;

/** The bill of the sale that a card saved: the last row of the same card. No model, the server makes the PDF. */
export function BillRow({ bill: { no, note, total, due } }: { bill: NonNullable<ShownCard["bill"]> }) {
  const [busy, setBusy] = useState<"share" | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const shares = useSyncExternalStore(never, canShareFiles, () => false);
  /** kept only for the second press; otherwise the bill is always made new */
  const ready = useRef<File | null>(null);

  const press = async (what: "share" | "download") => {
    setBusy(what);
    setError(null);
    setAgain(false);
    try {
      const file = ready.current ?? (await billFile(no));
      ready.current = null;
      if (what === "download") await saveFile(file, file.name);
      else if ((await shareFile(file)) === "again") {
        ready.current = file;
        setAgain(true);
      }
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(null);
    }
  };
  const button = (what: "share" | "download", label: string) => (
    <button type="button" disabled={busy !== null} aria-label={`${label} Bill ${no}`} title={label} aria-busy={busy === what} onClick={() => void press(what)} className="biz-download ui-focus hover:bg-card-strip disabled:opacity-60">
      <Icon name={what === "share" ? "forward" : "download"} strokeWidth={2} className={busy === what ? "animate-pulse" : undefined} />
    </button>
  );

  return (
    <section aria-label={`Bill ${no}`} className="ui-fade-in border-t border-card-line">
      <div className="biz-head biz-bill">
        <span aria-hidden="true" className="biz-mark biz-file bg-btn text-btn-text">
          PDF
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="biz-title">Bill {no}</h3>
          {note !== "" && <p className="biz-sub">{note}</p>}
        </div>
        <div className="biz-side">
          <p className="biz-title">{total}</p>
          {due !== undefined && <p className={`biz-sub ${due === null ? "" : "!text-bad"}`}>{due === null ? "Paid" : `${due} due`}</p>}
        </div>
        <div className="biz-pills">
        {shares && button("share", "Share")}
        {button("download", "Download")}
        </div>
      </div>
      {(again || error !== null) && (
        <div className="biz-foot">
          {again && (
            <p role="status" className="text-[13px] leading-[1.45] text-text-secondary">
              The bill is ready. Press Share again.
            </p>
          )}
          <ErrorLine>{error}</ErrorLine>
        </div>
      )}
    </section>
  );
}
