"use client";

import { t } from "@/lib/businessWords";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Switch from "@/components/ui/Switch";
import {
  CURRENCIES,
  KINDS,
  REQUIRED,
  SECTION_GROUPS,
  toggleSection,
  type Kind,
  type Section,
  type ShopForm,
} from "@/lib/business";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, IconBox, Row } from "./parts";

export const FIELD = "ui-field h-11 !rounded-[11px] max-lg:h-[50px] max-lg:!rounded-[14px] max-lg:!text-[16px]";
export const LABEL = "mb-1.5 block font-medium";

/** Name, type, city and currency: step 1 of the setup, and the settings. */
export function AboutFields({
  form,
  onChange,
  onKind,
}: {
  form: ShopForm;
  onChange: (part: Partial<ShopForm>) => void;
  onKind: (kind: Kind) => void;
}) {
  const phone = useIsPhone();
  const currency = CURRENCIES.find((item) => item.code === form.currency);
  return (
    <>
      <label className="block">
        <span className={LABEL}>{t("Business name")}</span>
        <input
          className={FIELD}
          value={form.name}
          maxLength={80}
          autoComplete="organization"
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </label>
      <div>
        <span className={LABEL}>{t("Type of business")}</span>
        <div role="radiogroup" aria-label={t("Type of business")} className={phone ? BOX : "grid grid-cols-3 gap-3"}>
          {KINDS.map((item) => {
            const on = form.kind === item.kind;
            return phone ? (
              <Row
                key={item.kind}
                left={<IconBox name={item.icon} />}
                title={item.label}
                sub={item.text}
                checked={on}
                onClick={() => onKind(item.kind)}
              />
            ) : (
              <button
                key={item.kind}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onKind(item.kind)}
                className={`ui-focus flex flex-col gap-2.5 rounded-[14px] border bg-card p-4 text-left transition-shadow duration-150 ${
                  on ? "border-btn shadow-[0_0_0_1px_var(--btn)]" : "border-card-line hover:bg-card-strip"
                }`}
              >
                <span className="flex w-full items-center justify-between">
                  <IconBox name={item.icon} />
                  {on && <Icon name="check" size={18} strokeWidth={2} />}
                </span>
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-text-secondary">{item.text}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex gap-3 max-lg:flex-col max-lg:gap-3.5">
        <label className="block min-w-0 flex-1">
          <span className={LABEL}>{t("City")}</span>
          <input
            className={FIELD}
            value={form.city ?? ""}
            maxLength={80}
            autoComplete="address-level2"
            onChange={(event) => onChange({ city: event.target.value })}
          />
        </label>
        <div className="min-w-0 flex-1">
          <span className={LABEL}>{t("Currency")}</span>
          <PopMenu
            label={t`Currency: ${form.currency}`}
            align="start"
            width={260}
            triggerClassName={`${FIELD} flex items-center justify-between gap-2 !py-0 text-left`}
            items={CURRENCIES.map(({ code, name }) => ({
              label: `${code}, ${name}`,
              checked: code === form.currency,
              onSelect: () => onChange({ currency: code }),
            }))}
          >
            <span className="truncate">
              {form.currency}
              {currency && `, ${currency.name}`}
            </span>
            <Icon name="chevronDown" size={16} className="text-text-secondary" />
          </PopMenu>
        </div>
      </div>
    </>
  );
}

/** The sections of the business with their switches. */
export function SectionSwitches({
  sections,
  onChange,
  without = [],
}: {
  sections: Section[];
  onChange: (sections: Section[]) => void;
  /** asked somewhere else on the same screen */
  without?: readonly Section[];
}) {
  return (
    <div className="grid grid-cols-2 content-start gap-x-4 gap-y-3.5 max-lg:grid-cols-1">
      {SECTION_GROUPS.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h2 className="mb-1.5 ml-0.5 text-[12.5px] font-medium text-text-secondary">{group.title}</h2>
          <div className={BOX}>
            {group.items.filter((item) => !without.includes(item.key)).map(({ key, label }) => {
              const required = REQUIRED.includes(key);
              const on = sections.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  disabled={required}
                  onClick={() => onChange(toggleSection(sections, key))}
                  className="flex w-full items-center gap-3 border-t border-row-line px-3.5 py-2 text-left outline-none first:border-t-0 focus-visible:bg-card-strip enabled:hover:bg-card-strip max-lg:px-4 max-lg:py-[13px]"
                >
                  <span className="min-w-0 flex-1">{label}</span>
                  {required && <span className="text-[12.5px] text-text-secondary">{t("Required")}</span>}
                  <span className={required ? "opacity-55" : undefined}>
                    <Switch on={on} size="md" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** What is sent: no spaces around the text, and no empty city. */
export const cleanForm = (form: ShopForm): ShopForm => ({
  ...form,
  name: form.name.trim(),
  city: form.city?.trim() || null,
});
