"use client";

import { useState } from "react";
import type { ConfirmState } from "@/components/ui/ConfirmDialog";
import { ROLE_LABEL, ROLE_TEXT, type Invite, type Member, type StaffRole } from "@/lib/business";
import { addInvite, businessErrorMessage, cancelInvite, changeRole, removeMember, renewInvite } from "@/lib/businessApi";
import { keepLink, knownLink } from "@/lib/businessStore";
import { BusinessDialog, CopyButton, ErrorLine, MAIN_BTN, RoleList } from "./parts";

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
    <BusinessDialog open={open} title="Invite a person" onClose={onClose} busy={busy} initialFocus="input">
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
        <span className="mb-1.5 block font-medium">Name</span>
        <input
          className="ui-field max-lg:!text-[16px]"
          value={name}
          maxLength={60}
          autoComplete="off"
          placeholder="Example"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div>
        <span className="mb-1.5 block font-medium">Role</span>
        <RoleList role={role} onPick={setRole} />
      </div>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy || name.trim() === ""} className={MAIN_BTN}>
        {busy ? "Making the link…" : "Create invite link"}
      </button>
    </form>
  );
}

export function LinkDialog({ shown, onClose }: { shown: ShownLink | null; onClose: () => void }) {
  return (
    <BusinessDialog
      open={shown !== null}
      title={shown === null ? "Invite link" : `Link for ${shown.name}`}
      onClose={onClose}
      initialFocus="[data-autofocus]"
    >
      {shown !== null && (
        <>
          <p className="leading-[1.5] text-text-secondary">
            {shown.renewed ? "This is a new link. The older one does not work any more. " : ""}
            Copy it and send it to {shown.name} yourself. It works once, for 7 days.
          </p>
          <input
            readOnly
            aria-label="Invite link"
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
      title={person === null ? "Role" : `Role of ${person.name}`}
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
          {target.invite.name} gets a new link for this role. The older link stops working.
        </p>
      )}
      <ErrorLine>{error}</ErrorLine>
      <button type="button" disabled={busy || role === now} onClick={() => void save()} className={MAIN_BTN}>
        {busy ? "Saving…" : `Make ${ROLE_LABEL[role]}`}
      </button>
    </>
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
    title: `Remove ${member.name}?`,
    body: `${member.name} can no longer open this business. The records they made stay.`,
    confirmLabel: "Remove",
    run: async () => {
      await inWords(removeMember(member.user_id));
      await done();
    },
  };
}

export function cancelState(invite: Invite, done: () => Promise<void>): ConfirmState {
  return {
    title: `Cancel the invite of ${invite.name}?`,
    body: "The link stops working at once. You can invite the person again later.",
    confirmLabel: "Cancel invite",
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
  invite.expired ? "The link is older than 7 days" : ROLE_TEXT[invite.role].row;
