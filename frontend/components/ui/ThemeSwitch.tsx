"use client";

import Icon, { type IconName } from "@/components/ui/icons";
import { applyTheme, useTheme, type Theme } from "@/lib/theme";

const OPTIONS = [
  { value: "light", label: "Light theme", icon: "sunSwitch" },
  { value: "dark", label: "Dark theme", icon: "moon" },
] as const satisfies readonly { value: Theme; label: string; icon: IconName }[];

/** The sun/moon switch at the bottom of the homepage and the login page. */
export default function ThemeSwitch({ option = 36 }: { option?: number }) {
  const { theme } = useTheme();
  return (
    <span className="s-switch" role="group" aria-label="Theme">
      {OPTIONS.map(({ value, label, icon }) => (
        <button
          key={value}
          type="button"
          aria-label={label}
          aria-pressed={theme === value}
          onClick={() => applyTheme(value)}
          style={{ width: option }}
        >
          <Icon name={icon} size={17} strokeWidth={1.75} />
        </button>
      ))}
    </span>
  );
}
