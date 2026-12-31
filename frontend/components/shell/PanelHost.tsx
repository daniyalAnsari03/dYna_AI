"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { later } from "@/components/ui/later";
import Modal from "@/components/ui/Modal";
import { closePanel, openPanel, panelNamed, usePanel, wentBackInside, type OpenPanel } from "@/lib/panels";

// each is loaded when it is opened
const AnalyticsPanel = later(() => import("@/components/analytics/AnalyticsPanel").then((file) => file.default));
const ApprovalsPanel = later(() => import("@/components/approvals/ApprovalsPanel").then((file) => file.default));
const CostsPanel = later(() => import("@/components/costs/CostsPanel").then((file) => file.default));
const EmployeesPanel = later(() => import("@/components/employees/EmployeesPanel").then((file) => file.default));
const SettingsPanel = later(() => import("@/components/settings/SettingsPanel").then((file) => file.default));

function PanelBody({ panel }: { panel: OpenPanel }) {
  switch (panel.name) {
    case "employees":
      return <EmployeesPanel />;
    case "analytics":
      return <AnalyticsPanel />;
    case "costs":
      return <CostsPanel />;
    case "approvals":
      return <ApprovalsPanel />;
    case "settings":
      return <SettingsPanel section={panel.section} />;
    default:
      return null;
  }
}

/** The popups of the login row, over whatever page is open. */
export default function PanelHost() {
  const panel = usePanel();
  const wanted = panelNamed(useSearchParams().get("panel"));

  // the old addresses (/costs, /settings, ...) lead to /new?panel=costs
  useEffect(() => {
    if (wanted !== null) openPanel(wanted);
  }, [wanted]);

  const close = () => {
    closePanel();
    if (wanted === null) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("panel");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };

  return (
    <Modal
      open={panel !== null && panel.name !== "search"}
      onClose={() => {
        if (wentBackInside()) return;
        if (panel?.back) openPanel(panel.back);
        else close();
      }}
      labelledBy="panel-title"
      mobile="page"
      className="flex h-[min(740px,calc(100dvh-48px))] w-[min(1080px,calc(100vw-48px))] flex-col overflow-hidden rounded-[18px] max-lg:h-full max-lg:w-full max-lg:rounded-none max-lg:border-0"
    >
      {panel !== null && panel.name !== "search" ? (
        <PanelBody key={`${panel.name}:${panel.section ?? ""}`} panel={panel} />
      ) : null}
    </Modal>
  );
}
