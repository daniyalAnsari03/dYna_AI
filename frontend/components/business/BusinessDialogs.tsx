"use client";

import { t } from "@/lib/businessWords";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import { later } from "@/components/ui/later";
import type { MyBusiness } from "@/lib/business";
import { closeDialog, useBusinessDialog, useSaid, type BusinessDialogState } from "@/lib/businessDialogs";
import { PAPER } from "@/lib/businessOrders";
import { monthLabel } from "@/lib/businessStaff";
import { coloursIn, coloursOf, hasVariants, joined } from "@/lib/businessStyles";
import { Shades } from "./DataView";
import { BusinessDialog } from "./parts";

/** The forms are loaded when the first of them is opened. */
const DialogContent = later(() => import("./DialogContent").then((file) => file.default));

/** The colours of the goods that the title names. */
function shadesOf(dialog: BusinessDialogState | null): readonly string[] {
  if (dialog === null) return [];
  if ("product" in dialog && dialog.product !== null) return coloursIn(dialog.product.name);
  if ("style" in dialog && dialog.style !== null) return dialog.style.colours;
  return dialog.kind === "divide" ? joined(dialog.rows.flatMap(coloursOf)) : [];
}

function titleOf(dialog: BusinessDialogState | null): string {
  switch (dialog?.kind) {
    case "add":
    case "add-buying":
    case "add-money":
    case "add-order":
    case "add-place":
      return t("Add");
    case "place-form":
      return dialog.place === null ? t("New place") : t("Change place");
    case "give-goods":
      return t("Give goods to show");
    case "given":
      return dialog.row.name;
    case "given-sold":
      return t("Sold by the other shop");
    case "given-back":
      return t("Goods came back");
    case "move-goods":
      return t("Move goods");
    case "goods":
      return dialog.product.name;
    case "person":
      return dialog.person.name;
    case "person-form":
      return dialog.person === null ? t("New person") : t("Change person");
    case "advance":
      return t`Advance for ${dialog.person.name}`;
    case "pay-salary":
      return t`Salary of ${dialog.person.name}`;
    case "salary":
      return `${dialog.salary.name}, ${monthLabel(dialog.salary.month)}`;
    case "salary-cancel":
      return t`Cancel the salary for ${monthLabel(dialog.salary.month)}`;
    case "tax-form":
      return t("GST rate");
    case "new-order":
      return t`New ${dialog.paper}`;
    case "order":
      return `${PAPER[dialog.paper]} ${dialog.no}`;
    case "order-status":
      return t`${dialog.status === "delivered" ? t("Deliver") : t("Cancel")} order ${dialog.order.no}`;
    case "rates":
      return dialog.name;
    case "rates-form":
      return dialog.list === null ? t("New price list") : t("Change price list");
    case "rates-remove":
      return t`Remove ${dialog.list.name}`;
    case "area-form":
      return dialog.area === null ? t("New area") : t("Change area");
    case "expense-form":
      return t("New expense");
    case "expense":
      return t`Expense ${dialog.expense.no}, ${dialog.expense.category}`;
    case "expense-cancel":
      return t`Cancel expense ${dialog.expense.no}`;
    case "money-move":
      return t("Move money");
    case "owner-money":
      return t("Owner's own money");
    case "count-money":
      return dialog.closing ? t("Close the day") : t("Write the money");
    case "form":
      return dialog.product === null ? t("New product") : t("Change product");
    case "stock":
      return t`Stock of ${dialog.product.name}`;
    case "count":
      return t`Count ${dialog.product.name}`;
    case "style":
    case "style-history":
      return dialog.style.name;
    case "divide":
      return t`Thaans of ${dialog.name}`;
    case "style-form":
      return t`Change ${dialog.style.name}`;
    case "style-stock":
      return t`Stock of ${dialog.style.name}`;
    case "style-count":
      return t`Count ${dialog.style.name}`;
    case "set-form":
      return dialog.set === null ? t("New set") : t("Change set");
    case "exchange":
      return t`Exchange, sale ${dialog.sale.no}`;
    case "import":
      return t("Add from Excel");
    case "product":
    case "history":
      return dialog.product.name;
    case "new-sale":
      return t("New sale");
    case "sale":
      return t`Sale ${dialog.no}`;
    case "check":
      return t`Check sale ${dialog.check.no}`;
    case "ask":
      return t("OK for a lower price");
    case "return":
      return t`Goods back from sale ${dialog.sale.no}`;
    case "cancel":
      return t`Cancel sale ${dialog.sale.no}`;
    case "customer-form":
      return dialog.person === null ? t("New customer") : t("Change customer");
    case "payment":
      return t`Payment of ${dialog.person.name}`;
    case "new-purchase":
      return t("New supplier bill");
    case "purchase":
      return t`Purchase ${dialog.no}`;
    case "purchase-photo":
      return t`Bill of purchase ${dialog.no}`;
    case "purchase-return":
      return t`Send goods back, purchase ${dialog.bill.no}`;
    case "purchase-cancel":
      return t`Cancel purchase ${dialog.bill.no}`;
    case "supplier-form":
      return dialog.person === null ? t("New supplier") : t("Change supplier");
    case "supplier-payment":
      return t`Payment to ${dialog.person.name}`;
    case "customer":
    case "ledger":
    case "supplier":
    case "supplier-ledger":
      return dialog.person.name;
    default:
      return "";
  }
}

/** dialogs with a table */
const WIDE: readonly BusinessDialogState["kind"][] = ["history", "import", "new-sale", "sale", "ask", "return", "ledger", "new-purchase", "purchase", "purchase-photo", "purchase-return", "supplier-ledger", "new-order", "order", "rates", "rates-form", "product", "divide", "style", "style-form", "style-stock", "style-count", "style-history", "set-form", "give-goods"];

/** The popup of every form of the business pages, and the short line after saving. */
export default function BusinessDialogs({ business, overInput }: { business: MyBusiness; overInput: boolean }) {
  const dialog = useBusinessDialog();
  const [busy, setBusy] = useState(false);
  const shades = shadesOf(dialog);
  return (
    <>
      <BusinessDialog
        open={dialog !== null}
        title={titleOf(dialog)}
        before={shades.length > 0 && <Shades colours={shades} />}
        onClose={closeDialog}
        busy={busy}
        wide={dialog !== null && (WIDE.includes(dialog.kind) || (dialog.kind === "form" && dialog.product === null && hasVariants(business)))}
      >
        {dialog !== null && <DialogContent dialog={dialog} business={business} busy={busy} setBusy={setBusy} />}
      </BusinessDialog>
      <SaidLine overInput={overInput} />
    </>
  );
}

/** "Saved. ..." for a few seconds, above the icon row of a phone and above the input. */
function SaidLine({ overInput }: { overInput: boolean }) {
  const said = useSaid();
  const reducedMotion = useReducedMotion();
  const away = reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 };
  return (
    <div role="status" className={`pointer-events-none fixed inset-x-4 z-40 flex justify-center ${overInput ? "bottom-[142px] max-lg:bottom-[160px]" : "bottom-[30px] max-lg:bottom-[92px]"}`}>
      <AnimatePresence>
        {said !== null && (
          <motion.p
            key={said.id}
            initial={away}
            animate={{ opacity: 1, y: 0 }}
            exit={away}
            transition={{ duration: reducedMotion ? 0.01 : 0.24 }}
            className="ui-pop flex max-w-[440px] items-center gap-2.5 !px-4 !py-3 leading-[1.4]"
          >
            <Icon name="check" size={17} strokeWidth={2} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{said.text}</span>
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
