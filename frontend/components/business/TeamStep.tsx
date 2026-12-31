"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { ROLE_LABEL, STAFF, type Invite, type Me } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { useIsPhone } from "@/lib/useIsPhone";
import { Avatar, BOX, copyText, ErrorLine, IconBox, Row } from "./parts";
import {
  cancelState,
  InviteDialog,
  inviteText,
  LinkDialog,
  linkOf,
  RoleDialog,
  type RoleTarget,
  type ShownLink,
} from "./teamDialogs";
import { useTeam } from "./useTeam";

const SMALL = "ui-ghost h-[34px] !rounded-[10px] !border-input-line !text-[14px] !font-medium max-lg:!rounded-[17px]";

/** Step 3 of the setup: the owner invites people, or skips it. */
export default function TeamStep({ me }: { me: Me }) {
  const phone = useIsPhone();
  const { team, error, refresh } = useTeam();
  const [inviting, setInviting] = useState(false);
  const [shown, setShown] = useState<ShownLink | null>(null);
  const [target, setTarget] = useState<RoleTarget | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const copy = async (invite: Invite) => {
    setProblem(null);
    try {
      const made = await linkOf(invite);
      if (!made.renewed && (await copyText(made.link))) {
        setCopied(invite.id);
        setTimeout(() => setCopied(null), 2500);
      } else {
        setShown(made);
      }
      if (made.renewed) await refresh();
    } catch (reason) {
      setProblem(businessErrorMessage(reason));
    }
  };

  const invites = team?.invites ?? [];
  const joined = (team?.members ?? []).filter((member) => member.user_id !== me.user_id);
  return (
    <>
      <div className={`${BOX} shrink-0`}>
        <Row
          left={<Avatar name={me.name} />}
          title={t`${me.name} (you)`}
          sub={me.email ?? undefined}
          right={<span className="text-text-secondary">{t("Owner")}</span>}
        />
        {joined.map((member) => (
          <Row
            key={member.user_id}
            left={<Avatar name={member.name} />}
            title={member.name}
            sub={t("Joined")}
            right={<span className="text-text-secondary">{ROLE_LABEL[member.role]}</span>}
          />
        ))}
        {invites.map((invite) => (
          <Row
            key={invite.id}
            left={<Avatar name={invite.name} />}
            title={invite.name}
            sub={phone ? ROLE_LABEL[invite.role] : inviteText(invite)}
            right={
              <span className="flex items-center gap-2.5">
                <PopMenu
                  label={t`Change ${invite.name}`}
                  width={210}
                  triggerClassName={
                    phone
                      ? "ui-focus grid size-9 place-items-center rounded-full"
                      : "ui-focus flex h-[34px] w-[130px] items-center justify-between rounded-[11px] border border-input-line bg-input px-3.5 text-[12.5px]"
                  }
                  items={[
                    ...STAFF.map(({ role }) => ({
                      label: ROLE_LABEL[role],
                      checked: invite.role === role,
                      onSelect: () => {
                        if (role !== invite.role) setTarget({ kind: "invite", invite, wanted: role });
                      },
                    })),
                    {
                      label: t("Cancel link"),
                      danger: true,
                      separated: true,
                      onSelect: () => setConfirm(cancelState(invite, refresh)),
                    },
                  ]}
                >
                  {phone ? (
                    <Icon name="dots" size={18} strokeWidth={2.5} />
                  ) : (
                    <>
                      {ROLE_LABEL[invite.role]}
                      <Icon name="chevronDown" size={14} />
                    </>
                  )}
                </PopMenu>
                <button
                  type="button"
                  aria-label={t`Copy the link of ${invite.name}`}
                  onClick={() => void copy(invite)}
                  className={SMALL}
                >
                  <Icon name={copied === invite.id ? "check" : "link"} size={15} />
                  <span role="status">{copied === invite.id ? t("Copied") : phone ? t("Link") : t("Copy link")}</span>
                </button>
              </span>
            }
          />
        ))}
      </div>
      <button
        type="button"
        onClick={() => setInviting(true)}
        className="ui-focus flex w-fit shrink-0 items-center gap-2.5 rounded py-1 font-medium"
      >
        <Icon name="plus" size={17} strokeWidth={1.5} />
        {invites.length + joined.length === 0 ? t("Add a person") : t("Add another person")}
      </button>
      <div className="flex shrink-0 items-center gap-2.5 rounded-[14px] border border-card-line bg-card px-4 py-3.5 max-lg:rounded-[18px]">
        <IconBox name="shieldPlain" />
        <p className="text-[12.5px] leading-[1.45] text-text-secondary max-lg:text-[13.5px]">
          {t("Each person sees only their own chats. You see all changes and who made them.")}
        </p>
      </div>
      <ErrorLine>{problem ?? error}</ErrorLine>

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
        }}
      />
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
