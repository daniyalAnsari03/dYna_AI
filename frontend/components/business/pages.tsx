"use client";

import { said, t } from "@/lib/businessWords";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { PageSize } from "@/components/chat/chatSize";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import {
  buys,
  changeText,
  dayText,
  firstName,
  leads,
  namesText,
  ROLE_LABEL,
  ROLE_TEXT,
  whenText,
  type Invite,
  type Member,
  type MyBusiness,
  type ShopForm,
} from "@/lib/business";
import { businessErrorMessage, updateBusiness } from "@/lib/businessApi";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { loadBusiness, setBusiness } from "@/lib/businessStore";
import { hasExpenses } from "@/lib/businessMoney";
import { coloursIn, joined } from "@/lib/businessStyles";
import { limitText } from "@/lib/businessWatch";
import { getOverview } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import BusinessInput, { addsOf } from "./BusinessInput";
import { CHIP, useNewChat } from "./chatPages";
import { Named, Tiles } from "./DataView";
import InputPage from "./InputPage";
import { Avatar, BOX, BusinessDialog, Chevron, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row, TITLE } from "./parts";
import { AboutFields, cleanForm, SectionSwitches } from "./SetupFields";
import {
  cancelState,
  InviteDialog,
  LimitDialog,
  LinkDialog,
  linkOf,
  removeState,
  RoleDialog,
  type RoleTarget,
  type ShownLink,
} from "./teamDialogs";
import { useLoaded } from "./useLoaded";
import { useScan } from "./useScan";
import { useTeam } from "./useTeam";
import { Leave, WithBusiness } from "./WithBusiness";

// ---------------------------------------------------------------- overview

export const OverviewPage = () => <WithBusiness>{(business) => <Overview business={business} />}</WithBusiness>;

/** The overview is no chat: it keeps its own width. */
const OVERVIEW_SIZE: PageSize = { side: "max-lg:px-[18px] lg:px-6", text: "max-w-[872px]", inputSide: "lg:px-6", input: "max-w-[872px]" };

function Overview({ business }: { business: MyBusiness }) {
  const { shop, me } = business;
  const phone = useIsPhone();
  const router = useRouter();
  const start = useNewChat();
  const scan = useScan(start);
  const version = useStockVersion();
  const { data, error } = useLoaded(`overview-${version}`, getOverview);
  const leader = leads(business);
  const stock = data !== null && data.products !== null;
  const chips: { label: string; icon: IconName; run: () => void }[] = [
    ...(me.role === "accounts" ? [] : [{ label: t("New sale"), icon: "sale" as const, run: () => openDialog({ kind: "new-sale", person: null }) }]),
    ...(buys(business) ? [{ label: t("Photo of a bill"), icon: "camera" as const, run: scan.pick }] : []),
    ...(hasExpenses(business) ? [{ label: t("New expense"), icon: "cash" as const, run: () => openDialog({ kind: "expense-form" }) }] : []),
    ...(shop.sections.includes("customers") && me.role !== "salesman"
      ? [{ label: t("Who has to pay"), icon: "users" as const, run: () => router.push("/business/reports?report=dues") }]
      : []),
    ...(leader
      ? [{ label: t("Add product"), icon: "box" as const, run: () => openDialog({ kind: "form", product: null }) }]
      : []),
    ...(me.role === "accounts" ? [] : [{ label: t("Low stock"), icon: "chart" as const, run: () => router.push(LOW_STOCK) }]),
  ];
  return (
    <InputPage
      size={OVERVIEW_SIZE}
      footer={
        <>
          {!phone && chips.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {chips.map((chip) => (
                <button key={chip.label} type="button" onClick={chip.run} className={CHIP}>
                  <Icon name={chip.icon} size={15} strokeWidth={1.5} />
                  {chip.label}
                </button>
              ))}
            </div>
          )}
          <ErrorLine>{scan.error}</ErrorLine>
          {scan.input}
          <BusinessInput placeholder={t("Ask about your shop")} adds={addsOf(business)} onSend={start} />
        </>
      }
    >
      <div>
        <h1 className={TITLE}>{t("Welcome,")}{" "}{firstName(me.name)}</h1>
        <p className="mt-1 text-text-secondary">{dayText(new Date())}</p>
      </div>
      <ErrorLine>{error}</ErrorLine>
      {data === null && error === null && <TileLines />}
      {data !== null && data.tiles.length > 0 && <Tiles tiles={data.tiles} />}
      {data !== null && (
      <section aria-label={t("Check these")} className="flex flex-col gap-2.5">
        <h2 className="font-medium max-lg:sr-only">{me.role === "accounts" ? t("Your work") : t("Check these")}</h2>
        <div className={`${BOX} empty:hidden`}>
          {(data.asks ?? 0) > 0 && (
            <Row
              href="/business/checks"
              left={<IconBox name="hand" />}
              title={data.asks === 1 ? t("1 person waits for your OK") : t`${data.asks} people wait for your OK`}
              sub={t("They need your OK for a sale")}
              right={<Pill tone="bad">{t("10 minutes")}</Pill>}
            />
          )}
          {(data.checks ?? 0) > 0 && (
            <Row
              href="/business/checks"
              left={<IconBox name="sale" />}
              title={data.checks === 1 ? t("1 sale below the normal price") : t`${data.checks} sales below the normal price`}
              sub={t("Look at them once")}
              right={<Chevron />}
            />
          )}
          {stock && data.low > 0 && (
            <Row
              href={LOW_STOCK}
              left={<IconBox name="box" />}
              title={data.low === 1 ? t("1 product is almost finished") : t`${data.low} products are almost finished`}
              sub={<Named name="" colours={joined(data.attention.slice(0, 2).flatMap((row) => coloursIn(row.text)))}>{namesText(data.attention.slice(0, 2).map((row) => (row.say === undefined ? row.text : said(row.say))), data.low)}</Named>}
              right={<span className="max-lg:hidden"><Pill tone="bad">{t("Low stock")}</Pill></span>}
            />
          )}
          {stock && data.products === 0 && leader && (
            <Row
              left={<IconBox name="box" />}
              title={t("Add your products")}
              sub={t("Write them, or add your list from Excel")}
              right={<Chevron />}
              onClick={() => openDialog({ kind: "add" })}
            />
          )}
          {stock && data.products !== 0 && data.low === 0 && (
            <Row left={<IconBox name="check" />} title={t("Stock is fine")} sub={t("Nothing is almost finished")} />
          )}
          {me.role === "owner" && <InviteRow />}
          {me.role !== "owner" && !leader && (
            <Row
              left={<IconBox name="shieldPlain" />}
              title={t`Your job in ${shop.name}: ${ROLE_LABEL[me.role]}`}
              sub={ROLE_TEXT[me.role].short}
            />
          )}
        </div>
      </section>
      )}
    </InputPage>
  );
}

const LOW_STOCK = "/business/products?filter=low";

function TileLines() {
  return (
    <DelayedSkeleton>
      <div className="grid grid-cols-4 gap-[13px] max-lg:grid-cols-2">
        {[1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className="h-[104px] w-full !rounded-[14px]" />
        ))}
      </div>
    </DelayedSkeleton>
  );
}

/** Only as long as the owner is alone in the business. */
function InviteRow() {
  const { team } = useTeam();
  if (team === null || team.members.length > 1 || team.invites.length > 0) return null;
  return (
    <Row
      href="/business/team"
      left={<IconBox name="users" />}
      title={t("Invite your team")}
      sub={t("Each person sees only what their job needs")}
      right={<Chevron />}
    />
  );
}

// ---------------------------------------------------------------- one section

/** An address without a page: back to the overview. */
export const SectionPage = () => <WithBusiness>{() => <Leave />}</WithBusiness>;

// ---------------------------------------------------------------- settings

export const SettingsPage = () => (
  <WithBusiness>
    {(business) => (business.me.role === "owner" ? <Settings business={business} /> : <Leave />)}
  </WithBusiness>
);

const formOf = ({ shop }: MyBusiness): ShopForm => ({
  name: shop.name,
  kind: shop.kind,
  city: shop.city,
  currency: shop.currency,
  sections: shop.sections,
});

function Settings({ business }: { business: MyBusiness }) {
  const saved = formOf(business);
  // only what was touched, so a refresh of the page data does not undo it
  const [edit, setEdit] = useState<Partial<ShopForm>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const form = { ...saved, ...edit };
  const clean = cleanForm(form);
  const changed = JSON.stringify(clean) !== JSON.stringify(saved);

  const change = (part: Partial<ShopForm>) => {
    setNote(null);
    setEdit((now) => ({ ...now, ...part }));
  };
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      setBusiness(await updateBusiness(clean));
      setEdit({});
      setNote({ error: false, text: t("Saved") });
    } catch (reason) {
      setNote({ error: true, text: businessErrorMessage(reason) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className={`${TITLE} shrink-0`}>{t("Business settings")}</h1>
      <AboutFields form={form} onChange={change} onKind={(kind) => change({ kind })} />
      <div>
        <p className="mb-3 font-medium">{t("What you use")}</p>
        <SectionSwitches sections={form.sections} onChange={(sections) => change({ sections })} />
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-3.5">
        {note !== null &&
          (note.error ? (
            <ErrorLine>{note.text}</ErrorLine>
          ) : (
            <span role="status" className="text-text-secondary">
              {note.text}
            </span>
          ))}
        <button
          type="button"
          disabled={busy || !changed || clean.name === ""}
          onClick={() => void save()}
          className={`${MAIN_BTN} max-lg:w-full`}
        >
          {busy ? t("Saving…") : t("Save changes")}
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- team

export const TeamPage = () => (
  <WithBusiness>{(business) => (leads(business) ? <TeamView business={business} /> : <Leave />)}</WithBusiness>
);

type Action = { label: string; icon: "users" | "link" | "trash" | "sale"; danger?: boolean; run: () => void };
type Person = { key: string; name: string; you: boolean; pill: ReactNode; member?: Member; invite?: Invite; actions: Action[] };

function TeamView({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const owner = business.me.role === "owner";
  const { team, changes, error, refresh, more } = useTeam(true);
  const [inviting, setInviting] = useState(false);
  const [shown, setShown] = useState<ShownLink | null>(null);
  const [target, setTarget] = useState<RoleTarget | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [limited, setLimited] = useState<Member | null>(null);
  const watched = business.shop.sections.includes("watch");
  const [picked, setPicked] = useState<Person | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const showLink = async (invite: Invite) => {
    setProblem(null);
    try {
      const link = await linkOf(invite);
      setShown(link);
      if (link.renewed) await refresh();
    } catch (reason) {
      setProblem(businessErrorMessage(reason));
      void refresh();
    }
  };

  const people: Person[] = [
    ...(team?.members ?? []).map((member): Person => ({
      key: member.user_id,
      name: member.name,
      you: member.user_id === business.me.user_id,
      pill: (
        <>
          <Pill>{ROLE_LABEL[member.role]}</Pill>
          {watched && typeof member.discount_limit === "number" && <Pill>{limitText(member.discount_limit)}</Pill>}
        </>
      ),
      member,
      actions:
        owner && member.role !== "owner"
          ? [
              { label: t("Change job"), icon: "users", run: () => setTarget({ kind: "member", member }) },
              ...(watched ? [{ label: t("Discount limit"), icon: "sale" as const, run: () => setLimited(member) }] : []),
              { label: t("Remove"), icon: "trash", danger: true, run: () => setConfirm(removeState(member, refresh)) },
            ]
          : [],
    })),
    ...(team?.invites ?? []).map((invite): Person => ({
      key: invite.id,
      name: invite.name,
      you: false,
      pill: invite.expired ? <Pill tone="bad">{t("Link expired")}</Pill> : <Pill>{t("Not joined yet")}</Pill>,
      invite,
      actions: owner
        ? [
            { label: t("Copy link"), icon: "link", run: () => void showLink(invite) },
            { label: t("Change job"), icon: "users", run: () => setTarget({ kind: "invite", invite }) },
            { label: t("Cancel link"), icon: "trash", danger: true, run: () => setConfirm(cancelState(invite, refresh)) },
          ]
        : [],
    })),
  ];
  const roleOf = (person: Person) => (person.member ?? person.invite)!.role;
  const named = (person: Person) => (person.you ? t`${person.name} (you)` : person.name);

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className={TITLE}>{t("Team")}</h1>
        {owner && (
          <button type="button" onClick={() => setInviting(true)} className={`${MAIN_BTN} max-lg:!h-10`}>
            <Icon name="plus" size={16} strokeWidth={2} />{" "}{t("Add person")}
          </button>
        )}
      </div>
      <ErrorLine>{problem ?? error}</ErrorLine>

      {team === null ? (
        error === null && <Lines />
      ) : phone ? (
        <div className={`${BOX} shrink-0`}>
          {people.map((person) => (
            <Row
              key={person.key}
              left={<Avatar name={person.name} />}
              title={named(person)}
              sub={person.member ? person.member.email ?? ROLE_TEXT[roleOf(person)].short : ROLE_LABEL[roleOf(person)]}
              right={<span className="flex shrink-0 flex-col items-end gap-1">{person.pill}</span>}
              onClick={person.actions.length > 0 ? () => setPicked(person) : undefined}
            />
          ))}
        </div>
      ) : (
        <div className={BOX}>
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="bg-card-strip text-left text-[12px] text-text-secondary">
                {[t("Person"), t("Job"), t("Can see"), t("Can change")].map((name) => (
                  <th key={name} scope="col" className="px-4 py-[9px] font-medium">
                    {name}
                  </th>
                ))}
                <th scope="col" className="w-12">
                  <span className="sr-only">{t("Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => {
                const role = roleOf(person);
                return (
                  <tr key={person.key} className="border-t border-row-line">
                    <td className="px-4 py-[11px]">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={person.name} />
                        <span className="min-w-0">
                          <span className="block font-medium [overflow-wrap:anywhere]">{named(person)}</span>
                          {person.member?.email && (
                            <span className="block text-[12.5px] text-text-secondary [overflow-wrap:anywhere]">
                              {person.member.email}
                            </span>
                          )}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-[11px]">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {person.invite && <span>{ROLE_LABEL[role]}</span>}
                        {person.pill}
                      </span>
                    </td>
                    <td className="px-4 py-[11px] text-text-secondary">{ROLE_TEXT[role].see}</td>
                    <td className="px-4 py-[11px] text-text-secondary">{ROLE_TEXT[role].change}</td>
                    <td className="pr-3 text-right">
                      {person.actions.length > 0 && (
                        <PopMenu
                          label={t`Actions for ${person.name}`}
                          width={180}
                          triggerClassName="ui-focus grid size-8 place-items-center rounded-lg text-text-secondary hover:text-text"
                          items={person.actions.map((action) => ({
                            label: action.label,
                            icon: <Icon name={action.icon} size={16} />,
                            danger: action.danger,
                            separated: action.danger,
                            onSelect: action.run,
                          }))}
                        >
                          <Icon name="dotsVertical" size={17} strokeWidth={2} />
                        </PopMenu>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {changes !== null && (
        <section aria-labelledby="recent-changes" className="flex shrink-0 flex-col gap-2.5">
          <h2 id="recent-changes" className="mt-1.5 font-medium">
            {t("New changes")}
          </h2>
          <div className={BOX}>
            {changes.rows.map((change) => {
              const { title, sub } = changeText(change);
              return (
                <Row
                  key={change.id}
                  left={<Avatar name={change.actor} />}
                  title={title}
                  sub={sub && <Named name={sub} />}
                  right={
                    <time dateTime={change.created_at} className="shrink-0 text-[12.5px] text-text-secondary">
                      {whenText(change.created_at)}
                    </time>
                  }
                />
              );
            })}
          </div>
          {changes.rows.length < changes.total && (
            <button type="button" onClick={() => void more()} className={`${GHOST_BTN} self-center`}>
              {t("Show more")}
            </button>
          )}
        </section>
      )}

      <BusinessDialog open={picked !== null} title={picked?.name ?? t("Person")} onClose={() => setPicked(null)}>
        <div className={`${BOX} shrink-0`}>
          {picked?.actions.map((action) => (
            <Row
              key={action.label}
              left={<IconBox name={action.icon} />}
              title={<span className={action.danger ? "text-bad" : undefined}>{action.label}</span>}
              onClick={() => {
                setPicked(null);
                action.run();
              }}
            />
          ))}
        </div>
      </BusinessDialog>
      <InviteDialog
        open={inviting}
        onClose={() => setInviting(false)}
        onDone={(link) => {
          setInviting(false);
          setShown(link);
          void refresh();
        }}
      />
      <LinkDialog shown={shown} onClose={() => setShown(null)} />
      <LimitDialog
        member={limited}
        onClose={() => setLimited(null)}
        onSaved={() => {
          setLimited(null);
          void refresh();
        }}
      />
      <RoleDialog
        target={target}
        onClose={() => setTarget(null)}
        onSaved={(link) => {
          setTarget(null);
          setShown(link);
          void refresh();
          void loadBusiness();
        }}
      />
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

function Lines() {
  return (
    <DelayedSkeleton>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-10 w-full !rounded-[14px]" />
        <Skeleton className="h-10 w-full !rounded-[14px]" />
      </div>
    </DelayedSkeleton>
  );
}
