"use client";

import { t } from "@/lib/businessWords";
import { useId, useRef, useState, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { isApiError } from "@/lib/errors";
import { businessErrorMessage } from "@/lib/businessApi";
import { stockChanged } from "@/lib/businessChats";
import { closeDialog, say } from "@/lib/businessDialogs";
import { shortPhone, type ShownCard } from "@/lib/businessWork";
import { FIELD, LABEL } from "./SetupFields";
import { useThaanQuestion } from "./ThaanPicker";

/** Fields and saving of the business forms. */

export function TextField({
  label,
  value,
  onChange,
  suggestions,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suggestions?: readonly string[];
  maxLength: number;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
}) {
  const list = useId();
  return (
    <label className="block min-w-0 flex-1">
      <span className={LABEL}>{label}</span>
      <input
        className={FIELD}
        value={value}
        autoComplete="off"
        list={suggestions === undefined ? undefined : list}
        onChange={(event) => onChange(event.target.value)}
        {...rest}
      />
      {suggestions !== undefined && (
        <datalist id={list}>
          {suggestions.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      )}
    </label>
  );
}

/** The phone of a person. A number that is too short can be saved, but it is said right there. */
export function PhoneField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [left, setLeft] = useState(false);
  const short = left ? shortPhone(value) : null;
  return (
    <div className="min-w-0 flex-1" onBlur={() => setLeft(true)} onFocus={() => setLeft(false)}>
      <TextField label={t("Phone")} value={value} maxLength={30} onChange={onChange} />
      {short !== null && <p role="status" className="mt-1.5 text-[12.5px] leading-[1.45] text-text-secondary">{short}</p>}
    </div>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  after,
  autoFocus,
  placeholder = "0",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** the currency or the unit, at the right side of the field */
  after?: string;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className={`${LABEL} truncate`}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          className={`${FIELD} tabular-nums ${after === undefined ? "" : "!pr-[72px]"}`}
          value={value}
          inputMode="decimal"
          autoComplete="off"
          maxLength={16}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)}
        />
        {after !== undefined && (
          <span className="pointer-events-none absolute right-3.5 top-1/2 max-w-[56px] -translate-y-1/2 truncate text-[13px] text-text-secondary">{after}</span>
        )}
      </div>
    </div>
  );
}

/** A field that opens a short list. */
export function ChoiceField({
  label,
  value,
  choices,
  width = 260,
}: {
  label: string;
  value: ReactNode;
  choices: { label: string; hint?: string; on: boolean; pick: () => void }[];
  width?: number;
}) {
  return (
    <div className="min-w-0 flex-1">
      <span className={LABEL}>{label}</span>
      <PopMenu
        label={label}
        align="start"
        width={width}
        maxHeight={320}
        triggerClassName={`${FIELD} flex items-center justify-between gap-2 !py-0 text-left`}
        items={choices.map((choice) => ({ label: choice.label, hint: choice.hint, checked: choice.on, onSelect: choice.pick }))}
      >
        <span className="truncate">{value}</span>
        <Icon name="chevronDown" size={16} className="text-text-secondary" />
      </PopMenu>
    </div>
  );
}

/** Two or three choices side by side, all in sight. */
export function SegField<T extends string>({ label, value, choices, onPick }: { label: string; value: T; choices: readonly { value: T; label: string }[]; onPick: (value: T) => void }) {
  return (
    <div className="min-w-0 flex-1">
      <span className={LABEL}>{label}</span>
      <div role="radiogroup" aria-label={label} className="flex h-11 rounded-[11px] border border-input-line bg-input p-[3px] max-lg:h-[50px] max-lg:rounded-[14px] max-lg:text-[16px]">
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={choice.value === value}
            onClick={() => onPick(choice.value)}
            className={`ui-focus flex min-w-0 flex-1 items-center justify-center rounded-[8px] px-2 max-lg:rounded-[11px] ${choice.value === value ? "bg-sel font-semibold" : "text-text-secondary hover:text-text"}`}
          >
            <span className="truncate">{choice.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Saves a form once. The same content keeps its request id, so a second press
 * or a retry after a lost line does not save it twice.
 */
export function useSaver(setBusy: (busy: boolean) => void) {
  const sent = useRef<{ text: string; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asking = useThaanQuestion();
  const save = (body: unknown, call: (requestId: string) => Promise<{ card: ShownCard }>) => {
    asking.fresh();
    return run(body, call);
  };
  const run = async (body: unknown, call: (requestId: string) => Promise<{ card: ShownCard }>) => {
    const text = JSON.stringify(body);
    if (sent.current?.text !== text) sent.current = { text, id: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const { card } = await asking.send(() => call(sent.current!.id));
      stockChanged();
      say(card.saved ?? t("Saved"));
      closeDialog();
    } catch (reason) {
      // refused by a rule: nothing was saved, so the next try is a new one
      if (isApiError(reason) && reason.status < 500) sent.current = null;
      if (!asking.asked(reason, () => void run(body, call))) setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return { save, error, setError, asking };
}
