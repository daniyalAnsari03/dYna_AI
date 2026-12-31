"use client";

import { said, t } from "@/lib/businessWords";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon, { type IconName } from "@/components/ui/icons";
import { ApiError } from "@/lib/errors";
import { leads, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged, useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog, say, useBusinessDialog, useSaid, type BusinessDialogState } from "@/lib/businessDialogs";
import { hasCash, hasExpenses } from "@/lib/businessMoney";
import { PAPER, takesOrders } from "@/lib/businessOrders";
import { hasPlaces } from "@/lib/businessPlaces";
import { coloursIn, coloursOf, hasVariants, joined } from "@/lib/businessStyles";
import { readStock } from "@/lib/businessStock";
import { monthLabel } from "@/lib/businessStaff";
import { amount, archiveProduct, productHistory, type Product } from "@/lib/businessWork";
import { AskView } from "./AskView";
import { CheckDetails } from "./checksPage";
import { CustomerDetails, CustomerForm, LedgerView } from "./CustomerDialogs";
import { DataTable, Shades } from "./DataView";
import ImportSteps from "./ImportSteps";
import { BOX, BusinessDialog, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { CountMoneyForm, ExpenseCancelForm, ExpenseDetails, ExpenseForm, MoveForm, OwnerMoneyForm } from "./MoneyForms";
import { AreaForm, OrderDetails, OrderForm, OrderStatusForm, RatesDetails, RatesForm, RatesRemoveForm } from "./OrderForms";
import { tabsOf } from "./ordersPage";
import { GiveForm, GivenBackForm, GivenDetails, GivenSoldForm } from "./GivenForms";
import { GoodsDetails, LiesIn, MoveGoodsForm, PlaceForm } from "./PlaceForms";
import ProductForm from "./ProductForm";
import PurchaseDetails, { BillPhoto } from "./PurchaseDetails";
import { PurchaseCancelForm, PurchaseForm, PurchaseReturnForm } from "./PurchaseForms";
import ExchangeForm from "./ExchangeForm";
import { DivideForm, DivideNote } from "./DivideForm";
import { RateBox, StockTable } from "./StockTable";
import { SetForm } from "./SetForms";
import SaleDetails from "./SaleDetails";
import { CancelForm, PaymentForm, ReturnForm, SaleForm } from "./SaleForms";
import { AdvanceForm, PaySalaryForm, PersonDetails, PersonForm, SalaryCancelForm, SalaryDetails, TaxForm } from "./StaffForms";
import { CountForm, StockForm } from "./StockForms";
import { ChangeStyle, NewProduct, StyleCountForm, StyleDetails, StyleHistory, StyleStockForm } from "./StyleForms";
import { SupplierDetails, SupplierForm, SupplierLedgerView, SupplierPaymentForm } from "./SupplierDialogs";
import { useLoaded } from "./useLoaded";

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

/** Every form of the business pages, and the short line after saving. */
export default function BusinessDialogs({ business, overInput }: { business: MyBusiness; overInput: boolean }) {
  const dialog = useBusinessDialog();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const { currency } = business.shop;

  let content = null;
  if (dialog?.kind === "add") content = <AddRows rows={hasVariants(business) ? [...ADD, ADD_SET] : ADD} />;
  else if (dialog?.kind === "set-form") content = <SetForm key={dialog.set?.id ?? "new"} set={dialog.set} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "exchange") content = <ExchangeForm sale={dialog.sale} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "form" && dialog.product === null && hasVariants(business)) content = <NewProduct currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "style") content = <StyleDetails style={dialog.style} currency={currency} leader={leads(business)} places={hasPlaces(business)} />;
  else if (dialog?.kind === "divide") content = <DivideForm key={dialog.id} id={dialog.id} name={dialog.name} rows={dialog.rows} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "style-form") content = <ChangeStyle style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "style-stock") content = <StyleStockForm style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "style-count") content = <StyleCountForm style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "style-history") content = <StyleHistory style={dialog.style} />;
  else if (dialog?.kind === "form") content = <ProductForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "stock") content = <StockForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "count") content = <CountForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "import") content = <ImportSteps variants={hasVariants(business)} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "history") content = <History product={dialog.product} />;
  else if (dialog?.kind === "product") {
    const { product } = dialog;
    content = <ProductDetails product={product} leader={leads(business)} places={hasPlaces(business)} currency={currency} onArchive={() => setConfirm(archiveState(product))} />;
  }
  else if (dialog?.kind === "new-sale") {
    const { kind, sections } = business.shop;
    content = <SaleForm variants={hasVariants(business)} person={dialog.person} shopKind={kind} customers={sections.includes("customers")} currency={currency} busy={busy} setBusy={setBusy} />;
  } else if (dialog?.kind === "sale") content = <SaleDetails key={dialog.no} no={dialog.no} leader={leads(business)} variants={hasVariants(business)} currency={currency} />;
  else if (dialog?.kind === "check") content = <CheckDetails key={dialog.check.no} check={dialog.check} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "ask") content = <AskView key={dialog.id} id={dialog.id} currency={currency} />;
  else if (dialog?.kind === "return") content = <ReturnForm variants={hasVariants(business)} currency={currency} sale={dialog.sale} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "cancel") content = <CancelForm sale={dialog.sale} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "customer") content = <CustomerDetails person={dialog.person} role={business.me.role} orders={takesOrders(business)} currency={currency} />;
  else if (dialog?.kind === "customer-form") content = <CustomerForm person={dialog.person} leader={leads(business)} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "payment") content = <PaymentForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "ledger") content = <LedgerView person={dialog.person} currency={currency} />;
  else if (dialog?.kind === "add-buying") content = <AddRows rows={ADD_BUYING} />;
  else if (dialog?.kind === "new-purchase") {
    content = <PurchaseForm variants={hasVariants(business)} person={dialog.person} expiry={business.shop.sections.includes("expiry")} currency={currency} busy={busy} setBusy={setBusy} />;
  } else if (dialog?.kind === "purchase") content = <PurchaseDetails key={dialog.no} no={dialog.no} leader={leads(business)} currency={currency} />;
  else if (dialog?.kind === "purchase-photo") content = <BillPhoto no={dialog.no} />;
  else if (dialog?.kind === "purchase-return") content = <PurchaseReturnForm variants={hasVariants(business)} currency={currency} bill={dialog.bill} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "purchase-cancel") content = <PurchaseCancelForm bill={dialog.bill} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "supplier") content = <SupplierDetails person={dialog.person} currency={currency} />;
  else if (dialog?.kind === "supplier-form") content = <SupplierForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "supplier-payment") content = <SupplierPaymentForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "add-money") content = <AddRows rows={addMoney(business)} />;
  else if (dialog?.kind === "expense-form") content = <ExpenseForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "expense") content = <ExpenseDetails expense={dialog.expense} leader={leads(business)} currency={currency} />;
  else if (dialog?.kind === "expense-cancel") content = <ExpenseCancelForm expense={dialog.expense} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "money-move") content = <MoveForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "owner-money") content = <OwnerMoneyForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "count-money") content = <CountMoneyForm key={String(dialog.closing)} closing={dialog.closing} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "supplier-ledger") content = <SupplierLedgerView person={dialog.person} currency={currency} />;
  else if (dialog?.kind === "add-order") content = <AddRows rows={addOrder(business)} />;
  else if (dialog?.kind === "new-order") {
    const { kind, sections } = business.shop;
    content = (
      <OrderForm variants={hasVariants(business)} key={`${dialog.paper}-${dialog.from?.no ?? 0}`} paper={dialog.paper} person={dialog.person} from={dialog.from} shopKind={kind} customers={sections.includes("customers")} currency={currency} busy={busy} setBusy={setBusy} />
    );
  } else if (dialog?.kind === "order") content = <OrderDetails key={`${dialog.paper}-${dialog.no}`} paper={dialog.paper} no={dialog.no} leader={leads(business)} orders={takesOrders(business)} currency={currency} />;
  else if (dialog?.kind === "order-status") content = <OrderStatusForm order={dialog.order} status={dialog.status} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "rates") content = <RatesDetails id={dialog.id} leader={leads(business)} currency={currency} />;
  else if (dialog?.kind === "rates-form") content = <RatesForm variants={hasVariants(business)} list={dialog.list} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "rates-remove") content = <RatesRemoveForm list={dialog.list} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "area-form") content = <AreaForm area={dialog.area} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "add-place") content = <AddRows rows={ADD_PLACE} />;
  else if (dialog?.kind === "place-form") content = <PlaceForm key={dialog.place?.id ?? "new"} place={dialog.place} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "goods") content = <GoodsDetails product={dialog.product} leader={leads(business)} />;
  else if (dialog?.kind === "give-goods") content = <GiveForm variants={hasVariants(business)} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "given") content = <GivenDetails row={dialog.row} />;
  else if (dialog?.kind === "given-sold") content = <GivenSoldForm key={dialog.row.id} row={dialog.row} shopKind={business.shop.kind} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "given-back") content = <GivenBackForm key={dialog.row.id} row={dialog.row} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "move-goods") content = <MoveGoodsForm product={dialog.product} from={dialog.from} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "person") content = <PersonDetails person={dialog.person} leader={leads(business)} currency={currency} />;
  else if (dialog?.kind === "person-form") content = <PersonForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "advance") content = <AdvanceForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "pay-salary") content = <PaySalaryForm id={dialog.person.id} month={null} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "salary") content = <SalaryDetails salary={dialog.salary} leader={leads(business)} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "salary-cancel") content = <SalaryCancelForm salary={dialog.salary} busy={busy} setBusy={setBusy} />;
  else if (dialog?.kind === "tax-form") content = <TaxForm tax={dialog.tax} busy={busy} setBusy={setBusy} />;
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
        {content}
      </BusinessDialog>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
      <SaidLine overInput={overInput} />
    </>
  );
}

type AddRow = { title: string; sub: string; icon: IconName; dialog: BusinessDialogState };
const ADD: readonly AddRow[] = [
  { get title() { return t("New product"); }, get sub() { return t("Name, price and stock"); }, icon: "box", dialog: { kind: "form", product: null } },
  { get title() { return t("Add from Excel"); }, get sub() { return t("From an Excel file"); }, icon: "file", dialog: { kind: "import" } },
];

const ADD_SET: AddRow = { get title() { return t("New set"); }, get sub() { return t("Some products with one price"); }, icon: "box", dialog: { kind: "set-form", set: null } };

const ADD_BUYING: readonly AddRow[] = [
  { get title() { return t("New supplier bill"); }, get sub() { return t("Goods that came in, with their prices"); }, icon: "file", dialog: { kind: "new-purchase", person: null } },
  { get title() { return t("New supplier"); }, get sub() { return t("Name, phone and money to pay"); }, icon: "truck", dialog: { kind: "supplier-form", person: null } },
];

const ADD_PLACE: readonly AddRow[] = [
  { get title() { return t("Move goods"); }, get sub() { return t("From one place to another"); }, icon: "arrowRight", dialog: { kind: "move-goods", product: null, from: null } },
  { get title() { return t("New place"); }, get sub() { return t("A godown or a second shop"); }, icon: "shop", dialog: { kind: "place-form", place: null } },
];

const ORDER_ROWS = {
  orders: { get sub() { return t("Goods for another day"); }, icon: "truck" },
  quotations: { get sub() { return t("Your prices on paper"); }, icon: "file" },
  rates: { get sub() { return t("Special prices of a customer"); }, icon: "pencil" },
  areas: { get sub() { return t("And who looks after it"); }, icon: "users" },
} as const;
const addOrder = (business: MyBusiness): AddRow[] =>
  tabsOf(business).flatMap(({ key, button, add }) => (button === null ? [] : [{ title: button, ...ORDER_ROWS[key], dialog: add }]));

const addMoney = (business: MyBusiness): AddRow[] => [
  ...(hasExpenses(business) ? [{ title: t("New expense"), sub: t("Rent, electricity, tea and the like"), icon: "cash" as const, dialog: { kind: "expense-form" as const } }] : []),
  ...(hasCash(business)
    ? [
        { title: t("Close the day"), sub: t("Count the cash and check it"), icon: "check" as const, dialog: { kind: "count-money" as const, closing: true } },
        { title: t("Move money"), sub: t("Like from cash to bank"), icon: "arrowRight" as const, dialog: { kind: "money-move" as const } },
        ...(leads(business) ? [{ title: t("Owner's own money"), sub: t("Taken out or put in"), icon: "users" as const, dialog: { kind: "owner-money" as const } }] : []),
        { title: t("Write the money"), sub: t("What the bank or the wallet shows now"), icon: "pencil" as const, dialog: { kind: "count-money" as const, closing: false } },
      ]
    : []),
];

function AddRows({ rows }: { rows: readonly AddRow[] }) {
  return (
    <div className={`${BOX} shrink-0`}>
      {rows.map((item) => (
        <Row key={item.title} left={<IconBox name={item.icon} />} title={item.title} sub={item.sub} onClick={() => openDialog(item.dialog)} />
      ))}
    </div>
  );
}

function archiveState(product: Product): ConfirmState {
  // one id for this question: a second press does not run twice
  const id = crypto.randomUUID();
  return {
    title: t`Remove ${product.name} from the list?`,
    body:
      product.stock > 0
        ? t`${amount(product.stock)} ${product.base_unit} are still in stock. They will not be counted now. The old history stays.`
        : t("It will not show in your products. The old history stays."),
    confirmLabel: t("Remove"),
    run: async () => {
      try {
        const { card } = await archiveProduct(id, product.id);
        stockChanged();
        say(card.saved === null ? t("Saved") : said(card.saved));
        closeDialog();
      } catch (reason) {
        throw new ApiError(businessErrorMessage(reason), 409);
      }
    },
  };
}

export function ProductDetails({
  product,
  leader,
  places,
  currency,
  onArchive,
}: {
  product: Product;
  leader: boolean;
  /** the shop keeps goods in several places */
  places: boolean;
  currency: string;
  onArchive: () => void;
}) {
  const unit = product.base_unit;
  const { data, error } = useLoaded(`stock-${product.id}-${useStockVersion()}`, () => readStock(product.id));
  const rows: [string, string][] = [
    ...(product.with_others === undefined ? [] : [[t("With other shops"), `${amount(product.with_others)} ${unit}`] as [string, string]]),
    ...(product.category === null ? [] : [[t("Category"), product.category] as [string, string]]),
    ...(product.description ? [[t("About it"), product.description] as [string, string]] : []),
    ...product.units.map((item): [string, string] => [t`1 ${item.name}`, `${amount(item.contains)} ${unit}`]),
    ...(product.low_stock_at === null ? [] : [[t("Low stock at"), `${amount(product.low_stock_at)} ${unit}`] as [string, string]]),
    ...(product.nicknames.length === 0 ? [] : [[t("Other names"), product.nicknames.join(", ")] as [string, string]]),
  ];
  return (
    <>
      <StockTable rows={[product]} parts={data?.parts ?? null} head={t("Product")} nameOf={(row) => row.name} total={false} currency={currency} />
      <RateBox product={product} currency={currency} />
      <ErrorLine>{error}</ErrorLine>
      {leader && <DivideNote rows={[product]} parts={data?.parts ?? null} id={product.id} name={product.name} />}
      {rows.length > 0 && <dl className={`${BOX} shrink-0`}>
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-5 border-t border-row-line px-4 py-[13px] first:border-t-0 max-lg:text-[15.5px]">
            <dt className="shrink-0 text-text-secondary">{label}</dt>
            <dd className="min-w-0 text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>}
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Rates in")}{" "}{currency}{t(", for one")}{" "}{unit}</p>
      {places && <LiesIn product={product} />}
      {leader && (
        <>
          <div className="flex shrink-0 gap-2.5">
            <button type="button" onClick={() => openDialog({ kind: "form", product })} className={`${GHOST_BTN} flex-1`}>
              {t("Change")}
            </button>
            <button type="button" onClick={() => openDialog({ kind: "stock", product })} className={`${MAIN_BTN} flex-1`}>
              {t("Add stock")}
            </button>
          </div>
          <div className={`${BOX} shrink-0`}>
            <Row left={<IconBox name="check" />} title={t("Count stock")} sub={t("Write how much is really there")} onClick={() => openDialog({ kind: "count", product })} />
            {places && <Row left={<IconBox name="arrowRight" />} title={t("Move goods")} sub={t("To another place")} onClick={() => openDialog({ kind: "move-goods", product, from: null })} />}
            <Row left={<IconBox name="clock" />} title={t("Stock history")} sub={t("The last 90 days")} onClick={() => openDialog({ kind: "history", product })} />
            <Row left={<IconBox name="trash" />} title={<span className="text-bad">{t("Remove from list")}</span>} onClick={onArchive} />
          </div>
        </>
      )}
    </>
  );
}

function History({ product }: { product: Product }) {
  const { data, error } = useLoaded(product.id, () => productHistory(product.id));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <p className="text-text-secondary">{t("Stock history of the last 90 days")}</p>
      {data.rows.length === 0 ? (
        <p className="leading-[1.5]">{t("Nothing changed in these days.")}</p>
      ) : (
        <div className={`${BOX} shrink-0`}>
          <DataTable columns={data.columns} rows={data.rows} label={data.title} />
        </div>
      )}
      {data.total > data.rows.length && (
        <p className="text-[12.5px] text-text-secondary">
          {t("The newest")}{" "}{data.rows.length}{" "}{t("of")}{" "}{data.total}{" "}{t("changes")}
        </p>
      )}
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
