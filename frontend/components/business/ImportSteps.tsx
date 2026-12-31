"use client";

import { said, t } from "@/lib/businessWords";
import { useRef, useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged } from "@/lib/businessChats";
import { closeDialog, say } from "@/lib/businessDialogs";
import {
  allowCard,
  denyCard,
  FIELDS,
  prepareImport,
  uploadSheet,
  type ColumnChoice,
  type Field,
  type SheetFile,
  type ShownCard,
} from "@/lib/businessWork";
import { CardContent, CardShell } from "./CardContent";
import { ChoiceField } from "./forms";
import { ErrorLine, GHOST_BTN, IconBox, MAIN_BTN } from "./parts";

const FIELD_NAME: Record<Field, string> = {
  get name() { return t("Product name"); },
  get size() { return t("Size"); },
  get colour() { return t("Colour"); },
  get category() { return t("Category"); },
  get unit() { return t("Unit"); },
  get qty() { return t("Stock"); },
  get cost() { return t("Purchase rate"); },
  get retail() { return t("Retail rate"); },
  get wholesale() { return t("Wholesale rate"); },
};
const notThere = () => t("Not in the file");

/** Choose a file, say which column is what, look at the card, save. */
export default function ImportSteps({ variants, busy, setBusy }: { variants: boolean; busy: boolean; setBusy: (busy: boolean) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<SheetFile | null>(null);
  const [columns, setColumns] = useState<ColumnChoice | null>(null);
  const [card, setCard] = useState<ShownCard | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const work = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const read = (chosen: File) =>
    work(async () => {
      const next = await uploadSheet(chosen);
      setFile(next);
      setColumns(next.guess);
    });
  const check = () =>
    work(async () => {
      if (file === null || columns === null) return;
      setNote(null);
      setCard((await prepareImport(crypto.randomUUID(), file.id, columns)).card);
    });
  const back = () => {
    // the card is not used any more; it would end by itself after a day
    if (card !== null) void denyCard(card).catch(() => undefined);
    setCard(null);
    setError(null);
  };
  const save = () =>
    work(async () => {
      if (card === null) return;
      const decision = await allowCard(card);
      if (decision.outcome === "failed") return setError(said(decision.say));
      if (decision.outcome === "renewed") {
        setCard(decision.card);
        setNote(t("Your products changed. Please check the list and save again."));
        return;
      }
      if (decision.card.state !== "saved") return setError(t("This list is closed. Go back and try again."));
      stockChanged();
      say(decision.card.saved === null ? t("Saved") : said(decision.card.saved));
      closeDialog();
    });

  if (file === null || columns === null) {
    return (
      <>
        <input
          ref={picker}
          type="file"
          accept=".xlsx"
          hidden
          aria-label={t("Excel file")}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen !== undefined) void read(chosen);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => picker.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const dropped = event.dataTransfer.files[0];
            if (dropped !== undefined && !busy) void read(dropped);
          }}
          className="ui-focus flex flex-col items-center gap-3 rounded-[14px] border border-dashed border-input-line bg-card px-5 py-8 text-center transition-colors duration-150 enabled:hover:bg-card-strip"
        >
          <IconBox name="file" />
          <span className="font-medium">{busy ? t("Reading the file…") : t("Choose an Excel file")}</span>
          <span className="max-w-[300px] text-[13px] leading-[1.5] text-text-secondary">
            {t("Put one product in each line. On the top line write Name, Stock, Purchase rate, Retail rate.")}{" "}{variants && t("Clothes: one line for each size and colour, and write Size and Colour on the top line too. ")}{t("Up to 2,000")}{" "}{variants ? "lines" : "products"}{t(". Excel file (.xlsx), 3 MB.")}
          </span>
        </button>
        <ErrorLine>{error}</ErrorLine>
      </>
    );
  }

  if (card !== null) {
    return (
      <>
        {note !== null && <p className="leading-[1.5] text-text-secondary">{note}</p>}
        <CardShell>
          <CardContent card={card.card} />
        </CardShell>
        <ErrorLine>{error}</ErrorLine>
        <div className="flex shrink-0 justify-end gap-2.5">
          <button type="button" disabled={busy} onClick={back} className={`${GHOST_BTN} max-lg:flex-1`}>
            {t("Back")}
          </button>
          <button type="button" disabled={busy} onClick={() => void save()} className={`${MAIN_BTN} max-lg:flex-1`}>
            {busy ? t("Saving…") : t("Save")}
          </button>
        </div>
      </>
    );
  }

  const sample = (column: string | null | undefined) => {
    if (column === null || column === undefined) return undefined;
    const at = file.columns.indexOf(column);
    const value = file.first_rows.map((row) => row[at]).find((item) => item !== null && item !== undefined);
    return value === undefined ? undefined : t`First value: ${value}`;
  };
  return (
    <>
      <p className="flex items-center gap-2.5 leading-[1.5]">
        <Icon name="file" size={17} />
        <span className="min-w-0 truncate font-medium">{file.name}</span>
        <span className="shrink-0 text-text-secondary">
          {file.rows.toLocaleString("en-US")} {file.rows === 1 ? "row" : "rows"}
        </span>
      </p>
      <p className="leading-[1.5] text-text-secondary">{t("Check what is in each column of your file.")}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 max-lg:grid-cols-1">
        {FIELDS.filter((field) => field in file.guess).map((field) => (
          <div key={field}>
            <ChoiceField
              label={field === "name" ? t`${FIELD_NAME[field]} (needed)` : FIELD_NAME[field]}
              value={columns[field] ?? notThere()}
              choices={[
                ...(field === "name" ? [] : [{ label: notThere(), on: columns[field] === null, pick: () => setColumns({ ...columns, [field]: null }) }]),
                ...file.columns.map((column) => ({
                  label: column,
                  on: columns[field] === column,
                  pick: () => setColumns({ ...columns, [field]: column }),
                })),
              ]}
            />
            {sample(columns[field]) !== undefined && (
              <p className="mt-1 truncate text-[12.5px] text-text-secondary">{sample(columns[field])}</p>
            )}
          </div>
        ))}
      </div>
      {file.left_out > 0 && (
        <p className="text-[13px] leading-[1.45] text-text-secondary">
          {t("The last")}{" "}{file.left_out.toLocaleString("en-US")}{" "}{t("lines are too many. Put them in another file.")}
        </p>
      )}
      <ErrorLine>{error}</ErrorLine>
      <div className="flex shrink-0 justify-end gap-2.5">
        <button type="button" disabled={busy} onClick={() => setFile(null)} className={`${GHOST_BTN} max-lg:flex-1`}>
          {t("Other file")}
        </button>
        <button type="button" disabled={busy || columns.name === null} onClick={() => void check()} className={`${MAIN_BTN} max-lg:flex-1`}>
          {busy ? t("Checking…") : t("Continue")}
        </button>
      </div>
    </>
  );
}
