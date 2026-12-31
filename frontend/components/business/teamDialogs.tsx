"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import type { ConfirmState } from "@/components/ui/ConfirmDialog";
import { ROLE_LABEL, ROLE_TEXT, type Invite, type Member, type StaffRole } from "@/lib/business";
import { addInvite, businessErrorMessage, cancelInvite, changeRole, removeMember, renewInvite } from "@/lib/businessApi";
import { keepLink, knownLink } from "@/lib/businessStore";
import { percentText, setLimit } from "@/lib/businessWatch";
import { typedNumber } from "@/lib/businessWork";
import { BOX, BusinessDialog, CopyButton, ErrorLine, MAIN_BTN, RoleList, Row } from "./parts";

/** The link of one person; `renewed` when an older link has just stopped. */
export type ShownLink = { name: string; link: string; renewed: boolean };

/** Name and role of a new person; the answer is their link. */
export function InviteDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (shown: ShownLink) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <BusinessDialog open={open} title={t("Add a person to your team")} onClose={onClose} busy={busy} initialFocus="input">
      <InviteForm busy={busy} setBusy={setBusy} onDone={onDone} />
    </BusinessDialog>
  );
}

function InviteForm({
  busy,
  setBusy,
  onDone,
}: {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDone: (shown: ShownLink) => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<StaffRole>("salesman");
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const { invite, token } = await addInvite(name.trim(), role);
      onDone({ name: invite.name, link: keepLink(invite.id, token), renewed: false });
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && name.trim() !== "") void create();
      }}
    >
      <label className="block">
        <span className="mb-1.5 block font-medium">{t("Name")}</span>
        <input
          className="ui-field max-lg:!text-[16px]"
          value={name}
          maxLength={60}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div>
        <span className="mb-1.5 block font-medium">{t("Job")}</span>
        <RoleList role={role} onPick={setRole} />
      </div>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy || name.trim() === ""} className={MAIN_BTN}>
        {busy ? t("Making the link…") : t("Make a link")}
      </button>
    </form>
  );
}

export function LinkDialog({ shown, onClose }: { shown: ShownLink | null; onClose: () => void }) {
  return (
    <BusinessDialog
      open={shown !== null}
      title={shown === null ? t("Team link") : t`Link for ${shown.name}`}
      onClose={onClose}
      initialFocus="[data-autofocus]"
    >
      {shown !== null && (
        <>
          <p className="leading-[1.5] text-text-secondary">
            {shown.renewed ? t("This is a new link. The old one does not work now. ") : ""}
            {t("Copy it and send it to")}{" "}{shown.name}{" "}{t("yourself. It works once, for 7 days.")}
          </p>
          <input
            readOnly
            aria-label={t("Team link")}
            className="ui-field shrink-0 max-lg:!text-[16px]"
            value={shown.link}
            onFocus={(event) => event.target.select()}
          />
          <CopyButton text={shown.link} />
        </>
      )}
    </BusinessDialog>
  );
}

/** The person whose role is being chosen; `wanted` is a choice made before. */
export type RoleTarget =
  | { kind: "member"; member: Member }
  | { kind: "invite"; invite: Invite; wanted?: StaffRole };

export function RoleDialog({
  target,
  onClose,
  onSaved,
}: {
  target: RoleTarget | null;
  onClose: () => void;
  /** with a link when the person has not joined yet: the role is part of it */
  onSaved: (shown: ShownLink | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const person = target === null ? null : target.kind === "member" ? target.member : target.invite;
  return (
    <BusinessDialog
      open={person !== null}
      title={person === null ? t("Job") : t`Job of ${person.name}`}
      onClose={onClose}
      busy={busy}
    >
      {target !== null && <RoleForm target={target} busy={busy} setBusy={setBusy} onSaved={onSaved} />}
    </BusinessDialog>
  );
}

function RoleForm({
  target,
  busy,
  setBusy,
  onSaved,
}: {
  target: RoleTarget;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSaved: (shown: ShownLink | null) => void;
}) {
  const now = target.kind === "member" ? target.member.role : target.invite.role;
  const [role, setRole] = useState<StaffRole>(
    (target.kind === "invite" ? target.wanted : undefined) ?? (now === "owner" ? "manager" : now),
  );
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (target.kind === "member") {
        await changeRole(target.member.user_id, role);
        onSaved(null);
      } else {
        onSaved(await newLink(target.invite, role));
      }
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <RoleList role={role} onPick={setRole} />
      {target.kind === "invite" && role !== now && (
        <p className="text-[13px] leading-[1.45] text-text-secondary">
          {target.invite.name}{" "}{t("gets a new link for this job. The old link stops working.")}
        </p>
      )}
      <ErrorLine>{error}</ErrorLine>
      <button type="button" disabled={busy || role === now} onClick={() => void save()} className={MAIN_BTN}>
        {busy ? t("Saving…") : t`Make ${ROLE_LABEL[role]}`}
      </button>
    </>
  );
}

const LIMITS: readonly { limit: number | null; title: string }[] = [
  { limit: null, get title() { return t("No limit"); } },
  { limit: 0, get title() { return t("No discount"); } },
  { limit: 5, get title() { return t("Up to 5%"); } },
  { limit: 10, get title() { return t("Up to 10%"); } },
];

/** How much below the normal price one person may sell without asking. */
export function LimitDialog({ member, onClose, onSaved }: { member: Member | null; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <BusinessDialog open={member !== null} title={member === null ? t("Discount limit") : t`Discount limit of ${member.name}`} onClose={onClose} busy={busy}>
      {member !== null && <LimitForm member={member} busy={busy} setBusy={setBusy} onSaved={onSaved} />}
    </BusinessDialog>
  );
}

function LimitForm({ member, busy, setBusy, onSaved }: { member: Member; busy: boolean; setBusy: (busy: boolean) => void; onSaved: () => void }) {
  const now = member.discount_limit ?? null;
  const known = LIMITS.some((item) => item.limit === now);
  const [picked, setPicked] = useState<number | null | "own">(known ? now : "own");
  const [typed, setTyped] = useState(known || now === null ? "" : String(now));
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const own = typedNumber(typed);
    const limit = picked === "own" ? own : picked;
    if (picked === "own" && (own === null || !Number.isFinite(own) || own > 100)) return setError(t("Write a number from 0 to 100."));
    setBusy(true);
    setError(null);
    try {
      await setLimit(member.user_id, limit === null ? null : Math.round(limit * 100) / 100);
      onSaved();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void save();
      }}
    >
      <p className="leading-[1.5] text-text-secondary">
        {t("Up to this,")}{" "}{member.name}{" "}{t("can sell below the normal price. For more,")}{" "}{member.name}{" "}{t("has to ask, and somebody must allow it within 10 minutes.")}
      </p>
      <div role="radiogroup" aria-label={t("Discount limit")} className={`${BOX} shrink-0`}>
        {LIMITS.map((item) => (
          <Row key={item.title} title={item.title} checked={picked === item.limit} onClick={() => setPicked(item.limit)} />
        ))}
        <Row title={t("Another percent")} sub={known || now === null ? undefined : t`Now ${percentText(now)}`} checked={picked === "own"} onClick={() => setPicked("own")} />
      </div>
      {picked === "own" && (
        <label className="block">
          <span className="mb-1.5 block font-medium">{t("Percent")}</span>
          <input className="ui-field max-lg:!text-[16px]" inputMode="decimal" value={typed} maxLength={6} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
        </label>
      )}
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={MAIN_BTN}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

async function newLink(invite: Invite, role?: StaffRole): Promise<ShownLink> {
  const made = await renewInvite(invite.id, role);
  return { name: made.invite.name, link: keepLink(made.invite.id, made.token), renewed: true };
}

/** The link made in this tab, or a new one: the server keeps only its hash. */
export async function linkOf(invite: Invite): Promise<ShownLink> {
  const known = invite.expired ? undefined : knownLink(invite.id);
  return known === undefined ? newLink(invite) : { name: invite.name, link: known, renewed: false };
}

export function removeState(member: Member, done: () => Promise<void>): ConfirmState {
  return {
    title: t`Remove ${member.name}?`,
    body: t`${member.name} cannot open this shop now. Their saved work stays.`,
    confirmLabel: t("Remove"),
    run: async () => {
      await inWords(removeMember(member.user_id));
      await done();
    },
  };
}

export function cancelState(invite: Invite, done: () => Promise<void>): ConfirmState {
  return {
    title: t`Cancel the link of ${invite.name}?`,
    body: t("The link stops working now. You can send a new one later."),
    confirmLabel: t("Cancel link"),
    run: async () => {
      await inWords(cancelInvite(invite.id));
      await done();
    },
  };
}

/** ConfirmDialog shows the message of an ApiError as it is, so it gets plain words. */
async function inWords(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (reason) {
    if (reason instanceof Error) reason.message = businessErrorMessage(reason);
    throw reason;
  }
}

export const inviteText = (invite: Invite) =>
  invite.expired ? t("The link is older than 7 days") : ROLE_TEXT[invite.role].row;
