"use client";

import { said, t } from "@/lib/businessWords";
import { useState } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import { type IconName } from "@/components/ui/icons";
import { ApiError } from "@/lib/errors";
import { leads, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged, useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog, say, type BusinessDialogState } from "@/lib/businessDialogs";
import { hasCash, hasExpenses } from "@/lib/businessMoney";
import { takesOrders } from "@/lib/businessOrders";
import { hasPlaces } from "@/lib/businessPlaces";
import { hasVariants } from "@/lib/businessStyles";
import { readStock } from "@/lib/businessStock";
import { amount, archiveProduct, productHistory, type Product } from "@/lib/businessWork";
import { AskView } from "./AskView";
import { CheckDetails } from "./checksPage";
import { CustomerDetails, CustomerForm, LedgerView } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import ImportSteps from "./ImportSteps";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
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

/** What stands in the popup: every form and every detail of the business pages. */
export default function DialogContent({
  dialog,
  business,
  busy,
  setBusy,
}: {
  dialog: BusinessDialogState;
  business: MyBusiness;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const { currency } = business.shop;

  let content = null;
  if (dialog.kind === "add") content = <AddRows rows={hasVariants(business) ? [...ADD, ADD_SET] : ADD} />;
  else if (dialog.kind === "set-form") content = <SetForm key={dialog.set?.id ?? "new"} set={dialog.set} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "exchange") content = <ExchangeForm sale={dialog.sale} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "form" && dialog.product === null && hasVariants(business)) content = <NewProduct currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "style") content = <StyleDetails style={dialog.style} currency={currency} leader={leads(business)} places={hasPlaces(business)} />;
  else if (dialog.kind === "divide") content = <DivideForm key={dialog.id} id={dialog.id} name={dialog.name} rows={dialog.rows} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "style-form") content = <ChangeStyle style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "style-stock") content = <StyleStockForm style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "style-count") content = <StyleCountForm style={dialog.style} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "style-history") content = <StyleHistory style={dialog.style} />;
  else if (dialog.kind === "form") content = <ProductForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "stock") content = <StockForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "count") content = <CountForm product={dialog.product} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "import") content = <ImportSteps variants={hasVariants(business)} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "history") content = <History product={dialog.product} />;
  else if (dialog.kind === "product") {
    const { product } = dialog;
    content = <ProductDetails product={product} leader={leads(business)} places={hasPlaces(business)} currency={currency} onArchive={() => setConfirm(archiveState(product))} />;
  }
  else if (dialog.kind === "new-sale") {
    const { kind, sections } = business.shop;
    content = <SaleForm variants={hasVariants(business)} person={dialog.person} shopKind={kind} customers={sections.includes("customers")} currency={currency} busy={busy} setBusy={setBusy} />;
  } else if (dialog.kind === "sale") content = <SaleDetails key={dialog.no} no={dialog.no} leader={leads(business)} variants={hasVariants(business)} currency={currency} />;
  else if (dialog.kind === "check") content = <CheckDetails key={dialog.check.no} check={dialog.check} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "ask") content = <AskView key={dialog.id} id={dialog.id} currency={currency} />;
  else if (dialog.kind === "return") content = <ReturnForm variants={hasVariants(business)} currency={currency} sale={dialog.sale} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "cancel") content = <CancelForm sale={dialog.sale} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "customer") content = <CustomerDetails person={dialog.person} role={business.me.role} orders={takesOrders(business)} currency={currency} />;
  else if (dialog.kind === "customer-form") content = <CustomerForm person={dialog.person} leader={leads(business)} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "payment") content = <PaymentForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "ledger") content = <LedgerView person={dialog.person} currency={currency} />;
  else if (dialog.kind === "add-buying") content = <AddRows rows={ADD_BUYING} />;
  else if (dialog.kind === "new-purchase") {
    content = <PurchaseForm variants={hasVariants(business)} person={dialog.person} expiry={business.shop.sections.includes("expiry")} currency={currency} busy={busy} setBusy={setBusy} />;
  } else if (dialog.kind === "purchase") content = <PurchaseDetails key={dialog.no} no={dialog.no} leader={leads(business)} currency={currency} />;
  else if (dialog.kind === "purchase-photo") content = <BillPhoto no={dialog.no} />;
  else if (dialog.kind === "purchase-return") content = <PurchaseReturnForm variants={hasVariants(business)} currency={currency} bill={dialog.bill} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "purchase-cancel") content = <PurchaseCancelForm bill={dialog.bill} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "supplier") content = <SupplierDetails person={dialog.person} currency={currency} />;
  else if (dialog.kind === "supplier-form") content = <SupplierForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "supplier-payment") content = <SupplierPaymentForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "add-money") content = <AddRows rows={addMoney(business)} />;
  else if (dialog.kind === "expense-form") content = <ExpenseForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "expense") content = <ExpenseDetails expense={dialog.expense} leader={leads(business)} currency={currency} />;
  else if (dialog.kind === "expense-cancel") content = <ExpenseCancelForm expense={dialog.expense} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "money-move") content = <MoveForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "owner-money") content = <OwnerMoneyForm currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "count-money") content = <CountMoneyForm key={String(dialog.closing)} closing={dialog.closing} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "supplier-ledger") content = <SupplierLedgerView person={dialog.person} currency={currency} />;
  else if (dialog.kind === "add-order") content = <AddRows rows={addOrder(business)} />;
  else if (dialog.kind === "new-order") {
    const { kind, sections } = business.shop;
    content = (
      <OrderForm variants={hasVariants(business)} key={`${dialog.paper}-${dialog.from?.no ?? 0}`} paper={dialog.paper} person={dialog.person} from={dialog.from} shopKind={kind} customers={sections.includes("customers")} currency={currency} busy={busy} setBusy={setBusy} />
    );
  } else if (dialog.kind === "order") content = <OrderDetails key={`${dialog.paper}-${dialog.no}`} paper={dialog.paper} no={dialog.no} leader={leads(business)} orders={takesOrders(business)} currency={currency} />;
  else if (dialog.kind === "order-status") content = <OrderStatusForm order={dialog.order} status={dialog.status} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "rates") content = <RatesDetails id={dialog.id} leader={leads(business)} currency={currency} />;
  else if (dialog.kind === "rates-form") content = <RatesForm variants={hasVariants(business)} list={dialog.list} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "rates-remove") content = <RatesRemoveForm list={dialog.list} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "area-form") content = <AreaForm area={dialog.area} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "add-place") content = <AddRows rows={ADD_PLACE} />;
  else if (dialog.kind === "place-form") content = <PlaceForm key={dialog.place?.id ?? "new"} place={dialog.place} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "goods") content = <GoodsDetails product={dialog.product} leader={leads(business)} />;
  else if (dialog.kind === "give-goods") content = <GiveForm variants={hasVariants(business)} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "given") content = <GivenDetails row={dialog.row} />;
  else if (dialog.kind === "given-sold") content = <GivenSoldForm key={dialog.row.id} row={dialog.row} shopKind={business.shop.kind} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "given-back") content = <GivenBackForm key={dialog.row.id} row={dialog.row} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "move-goods") content = <MoveGoodsForm product={dialog.product} from={dialog.from} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "person") content = <PersonDetails person={dialog.person} leader={leads(business)} currency={currency} />;
  else if (dialog.kind === "person-form") content = <PersonForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "advance") content = <AdvanceForm person={dialog.person} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "pay-salary") content = <PaySalaryForm id={dialog.person.id} month={null} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "salary") content = <SalaryDetails salary={dialog.salary} leader={leads(business)} currency={currency} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "salary-cancel") content = <SalaryCancelForm salary={dialog.salary} busy={busy} setBusy={setBusy} />;
  else if (dialog.kind === "tax-form") content = <TaxForm tax={dialog.tax} busy={busy} setBusy={setBusy} />;
  return (
    <>
      {content}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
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
