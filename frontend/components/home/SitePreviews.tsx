import Icon from "@/components/ui/icons";


/** The sample approval card on the homepage and the login page. */
export function ApprovalPreview({ phone = false }: { phone?: boolean }) {
  const side = phone ? 13 : 18;
  const end = phone ? "w-[50px] text-right" : "w-[60px] text-right";
  return (
    <div className="s-card">
      <div className="s-row s-line-b" style={{ padding: `${phone ? 12 : 14}px ${side}px` }}>
        <span className="s-ic">
          <Icon name="database" size={17} />
        </span>
        <div className="flex-1 leading-[1.35]">
          <div className="text-[14px] font-semibold">Update a row</div>
          <div className="s-mu mt-[3px] text-[12px]">My Store · products</div>
        </div>
        <span className="s-badge">Needs approval</span>
      </div>
      <div
        className="s-mu s-strip s-line-b flex text-[12px]"
        style={{ padding: `${phone ? 7 : 8}px ${side}px` }}
      >
        <span className="flex-[1.4]">Product</span>
        <span className="flex-1">Field</span>
        <span className={end}>Current</span>
        <span className={end}>New</span>
      </div>
      <div className="s-line-b flex text-[14px]" style={{ padding: `${phone ? 11 : 12}px ${side}px` }}>
        <span className="flex-[1.4] font-medium">Blue Mug</span>
        <span className="flex-1">stock</span>
        <s className={`s-mu ${end}`}>12</s>
        <b className={end}>40</b>
      </div>
      <div
        className="s-row s-strip"
        style={{ gap: 8, padding: `${phone ? 11 : 12}px ${side}px` }}
      >
        <Icon name="lockSmall" size={14} className="s-mu" />
        <span className="s-mu flex-1 text-[12px]">
          {phone ? "You decide." : "Nothing runs until you allow it."}
        </span>
        <span className="s-btn s-out s-tiny">Deny</span>
        <span className="s-btn s-tiny">Allow once</span>
      </div>
    </div>
  );
}

export const REORDER = [
  { name: "Blue Mug", stock: 12, sold: 21, left: "4 days" },
  { name: "Notebook Set", stock: 10, sold: 14, left: "5 days" },
  { name: "Desk Lamp", stock: 16, sold: 16, left: "7 days" },
] as const;

/** The sample answer table; `sold` adds the "Sold per week" column. */
export function ReorderPreview({ sold = false }: { sold?: boolean }) {
  const middle = sold ? "w-[110px] text-right" : "w-[80px] text-right";
  return (
    <div className="s-card s-deep">
      <div
        className="s-mu s-strip flex text-[12px]"
        style={{ padding: sold ? "11px 20px" : "9px 18px" }}
      >
        <span className="flex-1">Product</span>
        <span className="w-[80px] text-right">In stock</span>
        {sold && <span className={middle}>Sold per week</span>}
        <span className="w-[110px] text-right">Runs out in</span>
      </div>
      {REORDER.map((row) => (
        <div
          key={row.name}
          className="s-line-t flex items-center text-[14px]"
          style={sold ? { height: 54, padding: "0 20px" } : { height: 46, padding: "0 18px" }}
        >
          <span className="flex-1 font-medium">{row.name}</span>
          <span className="s-mu w-[80px] text-right">{row.stock}</span>
          {sold && <span className={`s-mu ${middle}`}>{row.sold}</span>}
          <b className="w-[110px] text-right font-semibold">{row.left}</b>
        </div>
      ))}
    </div>
  );
}
