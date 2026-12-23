"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/auth/UserRow";
import { ACCOUNT_MENU } from "@/components/chat/constants";
import { useShell } from "@/components/shell/AppShell";
import MobilePage, { RoundButton } from "@/components/shell/MobilePage";
import Icon, { type IconName } from "@/components/ui/icons";
import {
  getAgentTemplates,
  getMemorySettings,
  getUsageSummary,
  listApprovals,
  listMemories,
} from "@/lib/api";
import { listConnectors } from "@/lib/connectorsApi";
import { getEngine } from "@/lib/engine";
import { useMarketplaceEnabled } from "@/lib/marketplaceStatus";
import { visibleNavItems } from "@/lib/navItems";
import { lastDays, money } from "@/lib/panelFormat";
import { closePanel, openPanel } from "@/lib/panels";
import { useTheme } from "@/lib/theme";

type Values = Partial<
  Record<"employees" | "costs" | "approvals" | "connectors" | "memory" | "saved" | "pending", string>
>;

// shown at once when coming back from one of the pages; only for the same user
let last: { userId: string; values: Values } | null = null;

function useValues(userId: string | undefined): Values {
  const [values, setValues] = useState<Values>(() =>
    last !== null && last.userId === userId ? last.values : {},
  );

  useEffect(() => {
    if (userId === undefined) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const put = (next: Values) => {
      if (signal.aborted) return;
      last = { userId, values: { ...(last?.userId === userId ? last.values : {}), ...next } };
      setValues(last.values);
    };
    // a number that cannot be read stays empty; its page says what went wrong
    const quiet = () => {};
    void getAgentTemplates(signal)
      .then((rows) => put({ employees: String(rows.length) }))
      .catch(quiet);
    void getUsageSummary(lastDays(30), signal)
      .then((row) => put({ costs: row.estimated_cost === null ? "" : money(row.estimated_cost) }))
      .catch(quiet);
    void listApprovals({ status: "pending", limit: 100, signal })
      .then((rows) => put({ approvals: rows.length > 0 ? `${rows.length} pending` : "" }))
      .catch(quiet);
    if (getEngine() === "ts") {
      void listConnectors(signal)
        .then((rows) => put({ connectors: String(rows.length) }))
        .catch(quiet);
    }
    void getMemorySettings(signal)
      .then((row) => put({ memory: row.enabled ? "On" : "Off" }))
      .catch(quiet);
    void listMemories(signal)
      .then((rows) =>
        put({
          saved: String(rows.filter((row) => row.status === "active").length),
          pending: String(rows.filter((row) => row.status === "pending").length),
        }),
      )
      .catch(quiet);
    return () => controller.abort();
  }, [userId]);

  return values;
}

function Row({
  icon,
  label,
  value,
  onClick,
}: {
  icon: IconName;
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="ui-focus m-row focus-visible:-outline-offset-2">
      <Icon name={icon} size={20} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value !== undefined && value !== "" && (
        <span className="ui-fade-in text-[15px] text-text-secondary">{value}</span>
      )}
    </button>
  );
}

/** The settings page of a phone: the login row menu and the settings in one. */
export default function PhoneSettings() {
  const router = useRouter();
  const { user, name, email, letter, logout } = useAccount();
  const { openDrawer } = useShell();
  const { theme, toggleTheme } = useTheme();
  const values = useValues(user?.id);
  const marketplaceEnabled = useMarketplaceEnabled();
  const marketplace = visibleNavItems(ACCOUNT_MENU, marketplaceEnabled).find(
    (item) => item.href === "/marketplace",
  );

  const go = (href: string) => {
    closePanel();
    router.push(href);
  };

  return (
    <MobilePage
      bar={
        <RoundButton
          icon="menu"
          label="Open sidebar"
          onClick={() => {
            closePanel();
            openDrawer();
          }}
        />
      }
    >
      <h2 id="panel-title" className="mb-5 px-[17px] text-[27px] font-bold">
        Settings
      </h2>
      <div className="mx-3 mb-[18px] flex h-[68px] items-center gap-[13px] rounded-[22px] bg-m-card px-[13px]">
        {user && (
          <>
            <span
              aria-hidden="true"
              className="grid size-[42px] shrink-0 place-items-center rounded-full bg-m-track text-[14px] font-semibold"
            >
              {letter}
            </span>
            <span className="min-w-0">
              <span className="block truncate">{name}</span>
              {name !== email && (
                <span className="mt-[3px] block truncate text-[14px] text-text-secondary">{email}</span>
              )}
            </span>
          </>
        )}
      </div>
      <div className="m-group">
        <Row icon="users" label="AI Employees" value={values.employees} onClick={() => openPanel("employees", null, "settings")} />
        <Row icon="chart" label="Analytics" onClick={() => openPanel("analytics", null, "settings")} />
        <Row icon="wallet" label="Cost Manager" value={values.costs} onClick={() => openPanel("costs", null, "settings")} />
        {marketplace && (
          <Row icon={marketplace.icon} label={marketplace.label} onClick={() => go(marketplace.href)} />
        )}
      </div>
      <div className="m-group">
        <Row icon="shield" label="Approval Center" value={values.approvals} onClick={() => openPanel("approvals", null, "settings")} />
        <Row icon="plug" label="Connectors" value={values.connectors} onClick={() => go("/connectors")} />
      </div>
      <div className="m-group">
        <Row icon="brain" label="Memory" value={values.memory} onClick={() => openPanel("settings", "memory", "settings")} />
        <Row icon="bookmark" label="Saved memories" value={values.saved} onClick={() => openPanel("settings", "saved-memories", "settings")} />
        <Row icon="clock" label="Pending suggestions" value={values.pending} onClick={() => openPanel("settings", "pending-suggestions", "settings")} />
      </div>
      <div className="m-group !mb-0">
        <Row icon="sun" label="Appearance" value={theme === "dark" ? "Dark" : "Light"} onClick={toggleTheme} />
        <Row icon="logout" label="Log out" onClick={() => void logout()} />
      </div>
    </MobilePage>
  );
}
