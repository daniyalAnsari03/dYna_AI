"use client";

import { useEffect, useState } from "react";
import PanelFrame, { EmptyRow, PanelError } from "@/components/shell/PanelFrame";
import { Chevron, Expand, LINE, LIST } from "@/components/shell/PanelRow";
import Icon, { type IconName } from "@/components/ui/icons";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { friendlyErrorMessage, getAgentTemplates } from "@/lib/api";
import type { AgentTemplate, TeamTool } from "@/lib/types";

const TOOLS: Record<TeamTool, { label: string; icon: IconName }> = {
  web_search: { label: "Web search", icon: "search" },
  create_xlsx: { label: "Excel file", icon: "file" },
  create_pdf: { label: "PDF", icon: "file" },
  create_md: { label: "Markdown file", icon: "file" },
};

type Result = { attempt: number; templates: AgentTemplate[]; error: string | null };

export default function EmployeesPanel() {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  // undefined: nothing was clicked yet, the first row is open
  const [open, setOpen] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    void getAgentTemplates(controller.signal)
      .then((templates) => {
        if (!controller.signal.aborted) setResult({ attempt, templates, error: null });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ attempt, templates: [], error: friendlyErrorMessage(reason) });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  const ready = result?.attempt === attempt ? result : null;
  const templates = ready?.templates ?? [];
  const openKey = open === undefined ? (templates[0]?.key ?? null) : open;

  return (
    <PanelFrame
      title="AI Employees"
      nav="employees"
      subtitle="Specialists the team engine can assign to a task."
      busy={ready === null}
      aside={
        templates.length > 0 ? (
          <span className="text-text-secondary">{templates.length} available</span>
        ) : null
      }
    >
      <div className="pt-[22px] max-lg:pt-0">
        {ready === null ? (
          <DelayedSkeleton>
            <div className={LIST}>
              {Array.from({ length: 9 }, (_, row) => (
                <div key={row} className={`flex min-h-[50px] items-center gap-3 ${LINE}`}>
                  <span className="w-[210px] shrink-0 max-lg:w-[110px]">
                    <Skeleton className="h-3.5" style={{ width: 80 + ((row * 37) % 80) }} />
                  </span>
                  <Skeleton className="h-3 max-w-[340px] flex-1" />
                  <Skeleton className="ml-auto h-[26px] w-[105px] !rounded-[9px] max-lg:hidden" />
                </div>
              ))}
            </div>
          </DelayedSkeleton>
        ) : ready.error !== null ? (
          <PanelError message={ready.error} onRetry={() => setAttempt((value) => value + 1)} />
        ) : templates.length === 0 ? (
          <EmptyRow>No AI employees are available yet.</EmptyRow>
        ) : (
          <div className={`${LIST} ui-fade-in`}>
            {templates.map((template) => (
              <EmployeeRow
                key={template.key}
                template={template}
                open={openKey === template.key}
                onToggle={() => setOpen(openKey === template.key ? null : template.key)}
              />
            ))}
          </div>
        )}
      </div>
    </PanelFrame>
  );
}

function EmployeeRow({
  template,
  open,
  onToggle,
}: {
  template: AgentTemplate;
  open: boolean;
  onToggle: () => void;
}) {
  const responsibilities = (template.responsibilities ?? []).slice(0, 4);
  return (
    <div className={LINE}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="ui-focus flex min-h-[50px] w-full items-center gap-3 rounded-lg py-3 text-left max-lg:flex-wrap"
      >
        <span className="w-[210px] shrink-0 text-[14px] font-semibold max-lg:w-auto max-lg:flex-1">
          {template.name}
        </span>
        <span className="min-w-0 flex-1 text-[13px] text-text-secondary max-lg:order-last max-lg:basis-full">
          {template.description}
        </span>
        <span className="flex min-h-[26px] items-center gap-2">
          {template.allowed_tools.length === 0 ? (
            <span className="text-[12px] text-text-secondary">No tools</span>
          ) : (
            template.allowed_tools.map((tool) => (
              <span key={tool} className="ui-chip !px-[9px] !py-1 !text-[12px]">
                <Icon name={TOOLS[tool]?.icon ?? "file"} size={13} />
                {TOOLS[tool]?.label ?? tool}
              </span>
            ))
          )}
        </span>
        <Chevron open={open} />
      </button>
      <Expand open={open && responsibilities.length > 0}>
        <ul className="-mt-1 mb-3.5 ml-[222px] list-disc pl-4 text-[13px] leading-[1.8] text-text-secondary max-lg:ml-0">
          {responsibilities.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Expand>
    </div>
  );
}
