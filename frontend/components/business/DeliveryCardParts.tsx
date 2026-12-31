import { said, saidLabel, t } from "@/lib/businessWords";
import { useId } from "react";
import type { Card } from "@/lib/businessWork";
import { Named, CellText } from "./DataView";

export type DeliveryRate = NonNullable<Card["delivery"]>["rate"];
export type PickRate = (rate: DeliveryRate) => void;

export function DeliveryRates({ rate, pick, busy }: { rate: DeliveryRate; pick: PickRate; busy: boolean }) {
  const name = useId();
  return (
    <span className="rates" role="radiogroup" aria-label={t("Rate")}>
      {(["wholesale", "retail"] as const).map(option => (
        <label key={option}>
          <input type="radio" disabled={busy} name={name} value={option} checked={option === rate} onChange={() => pick(option)} />
          <span>{option === "wholesale" ? t("Wholesale") : t("Retail")}</span>
        </label>
      ))}
    </span>
  );
}

function ProductName({ name, colour }: { name: string; colour?: string | null }) {
  const at = name.lastIndexOf(", ");
  return (
    <Named name={name} colours={colour ? [colour] : undefined}>
      {at < 0 ? name : <>{name.slice(0, at)}<span className="tone"><span className="comma">, </span>{name.slice(at + 2)}</span></>}
    </Named>
  );
}

/** Keep the server's words and numbers. On narrow cards each row carries its own labels. */
export function DeliveryTable({ card, table }: { card: Card; table: NonNullable<Card["table"]> }) {
  return (
    <table aria-label={said(card.title)} className="w-full border-collapse text-[14px]">
      <thead>
        <tr className="h-9 border-b border-card-line bg-card-strip text-[12.5px] font-medium text-text-secondary">
          {table.columns.map(c => <th key={c.label} scope="col" className={c.number ? "text-right font-medium" : "text-left font-medium"}>{saidLabel(c.label)}</th>)}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={i} className="border-t border-row-line first:border-t-0">
            {row.map((value, j) => {
              const key = table.columns[j]!.label;
              const qty = key === "Quantity" && typeof value === "string" && /^(.+?) (\(.+\))$/.exec(value);
              const rate = key === "Rate" && typeof value === "string" && /^(.+)\n(.+?): (.+)$/.exec(value);
              return (
                <td key={key} className={j ? "text-right" : "text-left"}>
                  {j > 0 && j < row.length - 1 && value !== "" && <span className="detail-label">{saidLabel(key)}</span>}
                  <div>
                    {j === 0 && typeof value === "string" ? <ProductName name={value} colour={card.colours?.[i]} />
                      : qty ? <>{qty[1]} <small>{qty[2]}</small></>
                      : rate ? <>{saidLabel(rate[1]!)}<div className="per-unit"><span>{saidLabel(rate[2]!)}</span> {rate[3]}</div></>
                      : <CellText value={value} label={key} />}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Lines without a cost (including restricted roles) never gain a purchase price. */
export function DeliveryStock({ label, value }: Card["lines"][number]) {
  const parts = /^(.+), ((?:old |new )?stock), (.+)$/i.exec(label);
  if (!parts || typeof value !== "string") return <div><dt><Named name={label}>{saidLabel(label)}</Named></dt><dd><CellText value={value} label={label} /></dd></div>;
  const [, name, kind, cost] = parts;
  const full = value.endsWith(", all of it");
  return (
    <div className="stock">
      <dt>
        <span className="what"><ProductName name={name!} /></span>
        <span className="st"><span className="kind">{said(kind![0]!.toUpperCase() + kind!.slice(1))}</span><span className="r">{said(cost!)}</span></span>
      </dt>
      <dd><span className="len">{full ? <>{value.slice(0, -11)}<span className="rest">{t(", all of it")}</span></> : value}</span></dd>
    </div>
  );
}
