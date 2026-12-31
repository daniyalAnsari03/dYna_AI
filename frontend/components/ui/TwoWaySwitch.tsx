"use client";

import { applyTheme, useTheme, type Theme } from "@/lib/theme";

/** Two choices next to each other, the chosen one is filled. */
export default function TwoWaySwitch<Value extends string>({ label, options, value, phone, onPick }: {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  phone: boolean;
  onPick: (value: Value) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`flex min-w-0 flex-1 rounded-[10px] border border-input-line bg-card p-[3px] ${phone ? "h-10 text-[14px]" : "h-9 text-[13px]"}`}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onPick(option.value)}
          className={`ui-focus flex min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-[7px] px-1 ${option.value === value ? "bg-sel font-semibold" : "text-text-secondary hover:text-text"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Dark | Light, the same in the normal chat and in Business. */
export function DarkLightSwitch({ phone = false, label = "Appearance", dark = "Dark", light = "Light" }: {
  phone?: boolean;
  label?: string;
  dark?: string;
  light?: string;
}) {
  const { theme } = useTheme();
  const options: { value: Theme; label: string }[] = [{ value: "dark", label: dark }, { value: "light", label: light }];
  return <TwoWaySwitch label={label} options={options} value={theme} phone={phone} onPick={applyTheme} />;
}
