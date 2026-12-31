"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import LogoutDialog from "@/components/auth/LogoutDialog";
import { useAccount } from "@/components/auth/UserRow";
import { ACCOUNT_MENU } from "@/components/chat/constants";
import { useShell } from "@/components/shell/shellContext";
import MobilePage, { RoundButton } from "@/components/shell/MobilePage";
import Icon, { type IconName } from "@/components/ui/icons";
import {
  getAgentTemplates,
  getMemorySettings,
  getUsageSummary,
  listApprovals,
  listMemories,
} from "@/lib/api";
import { listAllConnectors } from "@/lib/mcpApi";
import { getEngine } from "@/lib/engine";
import { useMarketplaceEnabled } from "@/lib/marketplaceStatus";
import { visibleNavItems } from "@/lib/navItems";
import { lastDays, money } from "@/lib/panelFormat";
import { closePanel, openPanel } from "@/lib/panels";
import { leavesPage } from "@/lib/phoneGo";
import { DarkLightSwitch } from "@/components/ui/TwoWaySwitch";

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
      void listAllConnectors(signal)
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

export function SettingRow({
  icon,
  label,
  value,
  danger = false,
  onClick,
}: {
  icon: IconName;
  label: string;
  value?: string;
  /** red */
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={`ui-focus m-row focus-visible:-outline-offset-2 ${danger ? "!text-bad" : ""}`}>
      <Icon name={icon} size={20} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value !== undefined && value !== "" && (
        <span className="ui-fade-in text-[15px] text-text-secondary">{value}</span>
      )}
    </button>
  );
}

/** Name and email on top of the settings. */
export function AccountCard({
  user,
  name,
  email,
  letter,
}: Pick<ReturnType<typeof useAccount>, "user" | "name" | "email" | "letter">) {
  return (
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
  );
}

/** The settings page of a phone: the login row menu and the settings in one. */
export default function PhoneSettings() {
  const router = useRouter();
  const { user, name, email, letter, logout } = useAccount();
  const [leaving, setLeaving] = useState(false);
  const { openDrawer } = useShell();
  const values = useValues(user?.id);
  const marketplaceEnabled = useMarketplaceEnabled();
  const marketplace = visibleNavItems(ACCOUNT_MENU, marketplaceEnabled).find(
    (item) => item.href === "/marketplace",
  );

  const go = (href: string) => {
    // on the way to another page this one stays until the other is there
    if (leavesPage(href)) router.push(href);
    else closePanel();
  };

  return (
    <MobilePage
      bar={
        <RoundButton
          icon="menu"
          label="Open sidebar"
          onClick={openDrawer}
        />
      }
    >
      <h2 id="panel-title" className="mb-5 px-[17px] text-[27px] font-bold">
        Settings
      </h2>
      <AccountCard user={user} name={name} email={email} letter={letter} />
      <div className="m-group">
        <SettingRow icon="users" label="AI Employees" value={values.employees} onClick={() => openPanel("employees", null, "settings")} />
        <SettingRow icon="chart" label="Analytics" onClick={() => openPanel("analytics", null, "settings")} />
        <SettingRow icon="wallet" label="Cost Manager" value={values.costs} onClick={() => openPanel("costs", null, "settings")} />
        {marketplace && (
          <SettingRow icon={marketplace.icon} label={marketplace.label} onClick={() => go(marketplace.href)} />
        )}
      </div>
      <div className="m-group">
        <SettingRow icon="shield" label="Approval Center" value={values.approvals} onClick={() => openPanel("approvals", null, "settings")} />
        <SettingRow icon="plug" label="Connectors" value={values.connectors} onClick={() => go("/connectors")} />
      </div>
      <div className="m-group">
        <SettingRow icon="brain" label="Memory" value={values.memory} onClick={() => openPanel("settings", "memory", "settings")} />
        <SettingRow icon="bookmark" label="Saved memories" value={values.saved} onClick={() => openPanel("settings", "saved-memories", "settings")} />
        <SettingRow icon="clock" label="Pending suggestions" value={values.pending} onClick={() => openPanel("settings", "pending-suggestions", "settings")} />
      </div>
      <div className="m-group !mb-0">
        <div className="m-row">
          <Icon name="sun" size={20} />
          <DarkLightSwitch phone />
        </div>
        <SettingRow icon="logout" label="Log out" danger onClick={() => setLeaving(true)} />
      </div>
      <LogoutDialog open={leaving} onClose={() => setLeaving(false)} logout={logout} />
    </MobilePage>
  );
}
