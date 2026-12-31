"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Handle, TITLE_ICON, TITLE_ROW } from "@/components/chat/StepsSheet";
import Icon, { type IconName } from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import Modal from "@/components/ui/Modal";
import { ROLE_TEXT, STAFF, ROLE_LABEL, initials, type StaffRole } from "@/lib/business";
import { useIsPhone } from "@/lib/useIsPhone";

/** Small pieces every Business screen uses, with the sizes of the approved pictures. */

export const MAIN_BTN = "ui-btn h-[38px] !rounded-[10px] !px-[18px] !text-[14px] !font-semibold max-lg:h-[50px] max-lg:!rounded-[25px] max-lg:!text-[16px]";
export const GHOST_BTN = "ui-ghost h-[38px] !rounded-[10px] !border-input-line !px-[18px] !text-[14px] !font-medium max-lg:h-[50px] max-lg:!rounded-[25px] max-lg:!text-[16px]";
/** a box with rows; rounder on a phone */
export const BOX = "overflow-hidden rounded-[14px] border border-card-line bg-card max-lg:rounded-[18px]";
export const TITLE = "font-serif text-[28px] leading-[1.2] max-lg:text-[26px]";

export function BusinessLogo({ size = 24 }: { size?: number }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <LogoText size={size} />
      <span className="font-serif text-text-secondary" style={{ fontSize: Math.round(size * 0.68) }}>
        {t("Business")}
      </span>
    </span>
  );
}

/** The Y mark of dYna Business. */
/** The Y of components/dyna-brand.tsx, standing still, drawn around its middle. */
export function LogoShape() {
  return (
    <g strokeWidth="5" strokeLinecap="round">
      <path d="M-40 -42 0 0V52" stroke="#D97757" fill="none" />
      <path d="M40 -42 0 0" stroke="#EDB29C" />
      <circle r="8" fill="#F0B9A3" />
      <g fill="#D97757">
        <circle cx="-40" cy="-42" r="12" />
        <circle cx="40" cy="-42" r="12" />
        <circle cy="52" r="12" />
      </g>
    </g>
  );
}

export function BusinessMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="-68 -68 136 136" aria-hidden="true" className="block shrink-0">
      <LogoShape />
    </svg>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-[30px] shrink-0 place-items-center rounded-full bg-card-icon-bg text-[12px] font-semibold"
    >
      {initials(name)}
    </span>
  );
}

export function IconBox({ name }: { name: IconName }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-card-icon-bg">
      <Icon name={name} size={19} strokeWidth={1.5} />
    </span>
  );
}

export function Pill({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "bad" }) {
  return (
    <span
      className={`shrink-0 whitespace-nowrap rounded-full px-[9px] py-0.5 text-[11.5px] font-medium ${
        tone === "bad" ? "bg-bad-bg text-bad" : "bg-card-icon-bg"
      }`}
    >
      {children}
    </span>
  );
}

/** One row of a box: picture, title, small line, and something on the right. */
export function Row({
  left,
  title,
  sub,
  right,
  href,
  onClick,
  checked,
}: {
  left?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  href?: string;
  onClick?: () => void;
  /** set where one row of a group is chosen */
  checked?: boolean;
}) {
  const inside = (
    <>
      {left}
      <span className="min-w-0 flex-1">
        <span className="block font-medium [overflow-wrap:anywhere]">{title}</span>
        {sub !== undefined && sub !== "" && (
          <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-text-secondary [overflow-wrap:anywhere] max-lg:text-[13.5px]">
            {sub}
          </span>
        )}
      </span>
      {right}
      {checked !== undefined && (
        <span className="w-5 shrink-0">{checked && <Icon name="check" size={20} strokeWidth={2} />}</span>
      )}
    </>
  );
  const look =
    "flex w-full items-center gap-3 border-t border-row-line px-4 py-3 text-left first:border-t-0 max-lg:py-[13px]";
  const press = `${look} outline-none transition-colors duration-150 hover:bg-card-strip focus-visible:bg-card-strip`;
  if (href !== undefined) {
    return (
      <Link href={href} onClick={onClick} className={press}>
        {inside}
      </Link>
    );
  }
  if (onClick !== undefined) {
    return (
      <button
        type="button"
        role={checked === undefined ? undefined : "radio"}
        aria-checked={checked}
        onClick={onClick}
        className={press}
      >
        {inside}
      </button>
    );
  }
  return <div className={look}>{inside}</div>;
}

export const Chevron = () => <Icon name="chevronRight" size={16} className="text-text-secondary" />;

export function ErrorLine({ children }: { children: ReactNode }) {
  if (children === null || children === undefined) return null;
  return (
    <p role="alert" className="text-[13.5px] leading-[1.4] text-bad">
      {children}
    </p>
  );
}

/** A popup on a computer, a sheet from the bottom on a phone. */
export function BusinessDialog({
  open,
  title,
  before,
  onClose,
  busy = false,
  wide = false,
  initialFocus,
  children,
}: {
  open: boolean;
  title: string;
  /** small boxes in front of the title */
  before?: ReactNode;
  onClose: () => void;
  busy?: boolean;
  /** room for a table */
  wide?: boolean;
  initialFocus?: string;
  children: ReactNode;
}) {
  const phone = useIsPhone();
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={busy}
      label={title}
      initialFocus={initialFocus}
      mobile={phone ? "sheet" : "popup"}
      className={phone ? "max-h-[calc(100dvh-var(--m-top)-20px)]" : `flex max-h-[calc(100dvh-40px)] w-full flex-col rounded-[18px] p-6 text-[14px] ${wide ? "max-w-[680px]" : "max-w-[440px]"}`}
    >
      {phone ? (
        <>
          <Handle />
          <div className={TITLE_ROW}>
            <button type="button" aria-label={t("Close")} disabled={busy} onClick={onClose} className={TITLE_ICON}>
              <Icon name="close" size={22} />
            </button>
            <h2 className="flex min-w-0 items-center gap-2 font-semibold">{before}<span className="truncate">{title}</span></h2>
          </div>
          <div className="chat-scrollbar flex min-h-0 flex-col gap-3.5 overflow-y-auto px-[18px] pb-[max(26px,env(safe-area-inset-bottom))]">
            {children}
          </div>
        </>
      ) : (
        <>
          <div className="mb-[18px] flex shrink-0 items-center justify-between gap-3">
            <h2 className="flex min-w-0 items-center gap-2 text-[18px] font-semibold">{before}<span className="truncate">{title}</span></h2>
            <button
              type="button"
              aria-label={t("Close")}
              disabled={busy}
              onClick={onClose}
              className="ui-focus rounded text-text-secondary hover:text-text"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="chat-scrollbar -mx-6 -mb-6 flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-6">{children}</div>
        </>
      )}
    </Modal>
  );
}

export function RoleList({ role, onPick }: { role: StaffRole | null; onPick: (role: StaffRole) => void }) {
  return (
    <div role="radiogroup" aria-label={t("Job")} className={`${BOX} shrink-0`}>
      {STAFF.map((item) => (
        <Row
          key={item.role}
          left={<IconBox name={item.icon} />}
          title={ROLE_LABEL[item.role]}
          sub={ROLE_TEXT[item.role].short}
          checked={role === item.role}
          onClick={() => onPick(item.role)}
        />
      ))}
    </div>
  );
}

/** Copies text; false when the browser does not allow it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "Copy link" that says "Copied" for a moment. */
export function CopyButton({ text, className = MAIN_BTN }: { text: string; className?: string }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <button
      type="button"
      data-autofocus
      className={className}
      onClick={async () => {
        setSaid((await copyText(text)) ? t("Copied") : t("Select the link and copy it"));
        setTimeout(() => setSaid(null), 2500);
      }}
    >
      <Icon name={said === "Copied" ? "check" : "link"} size={16} />
      <span role="status">{said ?? t("Copy link")}</span>
    </button>
  );
}
