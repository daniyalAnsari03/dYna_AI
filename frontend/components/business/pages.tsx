"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import {
  businessNav,
  changeText,
  dayText,
  firstName,
  kindName,
  ROLE_LABEL,
  ROLE_TEXT,
  whenText,
  type Invite,
  type Member,
  type MyBusiness,
  type ShopForm,
} from "@/lib/business";
import { businessErrorMessage, updateBusiness } from "@/lib/businessApi";
import { loadBusiness, setBusiness, useBusiness } from "@/lib/businessStore";
import { useIsPhone } from "@/lib/useIsPhone";
import { Avatar, BOX, BusinessDialog, Chevron, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row, TITLE } from "./parts";
import { AboutFields, cleanForm, SectionSwitches } from "./SetupFields";
import {
  cancelState,
  InviteDialog,
  LinkDialog,
  linkOf,
  removeState,
  RoleDialog,
  type RoleTarget,
  type ShownLink,
} from "./teamDialogs";
import { useTeam } from "./useTeam";

/** The frame draws a page only with a business; this hands it over. */
function WithBusiness({ children }: { children: (business: MyBusiness) => ReactNode }) {
  const state = useBusiness();
  return state.status === "ready" ? children(state.business) : null;
}

/** A page the role may not open goes back to the overview. */
function Leave() {
  const router = useRouter();
  useEffect(() => router.replace("/business"), [router]);
  return null;
}

const leads = ({ me }: MyBusiness) => me.role === "owner" || me.role === "manager";

// ---------------------------------------------------------------- overview

export const OverviewPage = () => <WithBusiness>{(business) => <Overview business={business} />}</WithBusiness>;

function Overview({ business }: { business: MyBusiness }) {
  const { shop, me } = business;
  const about = [kindName(shop.kind), shop.city, shop.currency].filter(Boolean).join(", ");
  return (
    <>
      <div className="shrink-0">
        <h1 className={TITLE}>Welcome, {firstName(me.name)}</h1>
        <p className="mt-1 text-text-secondary">{dayText(new Date())}</p>
      </div>
      <div className={`${BOX} shrink-0`}>
        {leads(business) && <TeamRow owner={me.role === "owner"} />}
        {me.role === "owner" ? (
          <Row href="/business/settings" left={<IconBox name="shop" />} title={shop.name} sub={about} right={<Chevron />} />
        ) : (
          <Row left={<IconBox name="shop" />} title={shop.name} sub={about} />
        )}
        {me.role !== "owner" && (
          <Row left={<IconBox name="shieldPlain" />} title={`Your role: ${ROLE_LABEL[me.role]}`} sub={ROLE_TEXT[me.role].short} />
        )}
      </div>
      <p className="px-0.5 leading-[1.5] text-text-secondary">
        Sales, stock, udhaar and expenses are being built and open here one after another.
      </p>
    </>
  );
}

function TeamRow({ owner }: { owner: boolean }) {
  const { team } = useTeam();
  const people = team?.members.length ?? 0;
  const open = team?.invites.length ?? 0;
  const alone = owner && team !== null && people === 1 && open === 0;
  const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
  return (
    <Row
      href="/business/team"
      left={<IconBox name="users" />}
      title={alone ? "Invite your team" : "Team"}
      sub={
        team === null
          ? "People and roles"
          : alone
            ? "Each person sees only what their role allows"
            : `${people === 1 ? "1 person" : `${people} people`}${open > 0 ? `, ${count(open, "open invite")}` : ""}`
      }
      right={<Chevron />}
    />
  );
}

// ---------------------------------------------------------------- one section

/** A part that is built in a later step. It says so and shows no made-up figures. */
export function SectionPage() {
  const { section } = useParams<{ section: string }>();
  return (
    <WithBusiness>
      {({ shop, me }) => {
        const item = businessNav(me.role, shop.sections).find(({ href }) => href === `/business/${section}`);
        if (item === undefined) return <Leave />;
        return (
          <>
            <h1 className={`${TITLE} shrink-0`}>{item.label}</h1>
            <div className="m-auto flex max-w-[360px] flex-col items-center gap-3.5 pb-16 text-center">
              <IconBox name={item.icon} />
              <p className="leading-[1.5] text-text-secondary">This part is being built. It will open here.</p>
            </div>
          </>
        );
      }}
    </WithBusiness>
  );
}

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
      setNote({ error: false, text: "Saved" });
    } catch (reason) {
      setNote({ error: true, text: businessErrorMessage(reason) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className={`${TITLE} shrink-0`}>Business settings</h1>
      <AboutFields form={form} onChange={change} onKind={(kind) => change({ kind })} />
      <div>
        <p className="mb-3 font-medium">Sections</p>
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
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- team

export const TeamPage = () => (
  <WithBusiness>{(business) => (leads(business) ? <TeamView business={business} /> : <Leave />)}</WithBusiness>
);

type Action = { label: string; icon: "users" | "link" | "trash"; danger?: boolean; run: () => void };
type Person = { key: string; name: string; you: boolean; pill: ReactNode; member?: Member; invite?: Invite; actions: Action[] };

function TeamView({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const owner = business.me.role === "owner";
  const { team, changes, error, refresh, more } = useTeam(true);
  const [inviting, setInviting] = useState(false);
  const [shown, setShown] = useState<ShownLink | null>(null);
  const [target, setTarget] = useState<RoleTarget | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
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
      pill: <Pill>{ROLE_LABEL[member.role]}</Pill>,
      member,
      actions:
        owner && member.role !== "owner"
          ? [
              { label: "Change role", icon: "users", run: () => setTarget({ kind: "member", member }) },
              { label: "Remove", icon: "trash", danger: true, run: () => setConfirm(removeState(member, refresh)) },
            ]
          : [],
    })),
    ...(team?.invites ?? []).map((invite): Person => ({
      key: invite.id,
      name: invite.name,
      you: false,
      pill: invite.expired ? <Pill tone="bad">Link expired</Pill> : <Pill>Not joined yet</Pill>,
      invite,
      actions: owner
        ? [
            { label: "Copy link", icon: "link", run: () => void showLink(invite) },
            { label: "Change role", icon: "users", run: () => setTarget({ kind: "invite", invite }) },
            { label: "Cancel invite", icon: "trash", danger: true, run: () => setConfirm(cancelState(invite, refresh)) },
          ]
        : [],
    })),
  ];
  const roleOf = (person: Person) => (person.member ?? person.invite)!.role;
  const named = (person: Person) => (person.you ? `${person.name} (you)` : person.name);

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 className={TITLE}>Team</h1>
        {owner && (
          <button type="button" onClick={() => setInviting(true)} className={`${MAIN_BTN} max-lg:!h-10`}>
            <Icon name="plus" size={16} strokeWidth={2} /> Invite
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
              right={person.pill}
              onClick={person.actions.length > 0 ? () => setPicked(person) : undefined}
            />
          ))}
        </div>
      ) : (
        <div className={BOX}>
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="bg-card-strip text-left text-[12px] text-text-secondary">
                {["Person", "Role", "Can see", "Can change"].map((name) => (
                  <th key={name} scope="col" className="px-4 py-[9px] font-medium">
                    {name}
                  </th>
                ))}
                <th scope="col" className="w-12">
                  <span className="sr-only">Actions</span>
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
                          label={`Actions for ${person.name}`}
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
            Recent changes
          </h2>
          <div className={BOX}>
            {changes.rows.map((change) => {
              const { title, sub } = changeText(change);
              return (
                <Row
                  key={change.id}
                  left={<Avatar name={change.actor} />}
                  title={title}
                  sub={sub}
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
              Show more
            </button>
          )}
        </section>
      )}

      <BusinessDialog open={picked !== null} title={picked?.name ?? "Person"} onClose={() => setPicked(null)}>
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
