"use client";

import { Fragment, useState } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import Modal from "@/components/ui/Modal";
import { stepName, type StepGroup, type ToolStep } from "@/lib/toolSteps";

const TOOL_ICONS: Record<string, IconName> = {
  calculate: "code",
  web_search: "search",
  image_search: "image",
  create_pdf: "file",
  create_xlsx: "file",
  create_md: "file",
  send_email: "mail",
  mcp_call: "node",
};

function iconOf(step: ToolStep): IconName {
  return step.tool === undefined ? "database" : (TOOL_ICONS[step.tool] ?? "database");
}

export function Handle() {
  return (
    <span
      aria-hidden="true"
      className="mx-auto mt-1.5 block h-[5px] w-9 shrink-0 rounded-[3px] bg-[var(--m-handle)]"
    />
  );
}

export const TITLE_ROW = "relative flex h-14 shrink-0 items-center justify-center px-16";
export const TITLE_ICON = "ui-focus absolute left-[15px] top-1.5 grid size-11 place-items-center rounded-full";

/** The steps of an answer on a phone; one step opens over them. */
export default function StepsSheet({
  open,
  title,
  steps,
  onClose,
}: {
  open: boolean;
  title: string;
  steps: readonly ToolStep[];
  onClose: () => void;
}) {
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = steps.find((step) => step.id === detailId) ?? null;
  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        label={title}
        mobile="sheet"
        dim={detail === null}
        className="max-h-[calc(100dvh-var(--m-top)-54px)] min-h-[47dvh]"
      >
        <Handle />
        <div className={TITLE_ROW}>
          <button type="button" aria-label="Close" onClick={onClose} className={TITLE_ICON}>
            <Icon name="close" size={22} />
          </button>
          <h2 className="truncate font-semibold">{title}</h2>
        </div>
        <ul className="chat-scrollbar min-h-0 flex-1 overflow-y-auto pb-8 pl-[22px] pr-5 pt-2">
          {steps.map((step, index) => (
            <li key={step.id} className="relative flex gap-[18px] pb-[22px]">
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 left-2.5 top-7 border-l border-[var(--m-link)]"
                />
              )}
              <Icon name={iconOf(step)} size={21} />
              <StepLine step={step} onOpen={() => setDetailId(step.id)} />
            </li>
          ))}
        </ul>
      </Modal>
      <Modal
        open={open && detail !== null}
        onClose={() => setDetailId(null)}
        label={detail === null ? title : stepName(detail)}
        mobile="sheet"
        dim={false}
        className="h-[calc(100dvh-var(--m-top))]"
      >
        {detail !== null && <StepDetail step={detail} onBack={() => setDetailId(null)} />}
      </Modal>
    </>
  );
}

function StepLine({ step, onOpen }: { step: ToolStep; onOpen: () => void }) {
  const failed = step.status === "failed";
  if (step.note !== null) {
    return (
      <div className="min-w-0 flex-1">
        <p className="font-medium">{step.note}</p>
        {(step.detail !== null || failed) && (
          <p className={`mt-[5px] text-[14px] ${failed ? "text-bad" : "text-step"}`}>
            {failed ? "Not finished" : step.detail}
          </p>
        )}
      </div>
    );
  }
  const status = failed ? "Failed" : step.status === "running" ? "Running" : null;
  return (
    <button
      type="button"
      data-step=""
      onClick={onOpen}
      className="ui-focus flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left active:opacity-75"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{stepName(step)}</span>
        <span className="mt-[5px] block truncate text-[14px] text-step">
          {[step.detail, status].filter(Boolean).join(" · ")}
        </span>
      </span>
      <Icon name="chevronRight" size={15} className="text-step" />
    </button>
  );
}

const PART = "font-medium text-text-secondary";

/** A list of small rows reads as "name ... value", anything else as fields. */
function asPairs(groups: readonly StepGroup[]): { label: string; value: string }[] | null {
  const rows = groups.filter((group) => group.title !== null);
  if (rows.length === 0 || rows.length !== groups.length) return null;
  if (rows.some((row) => row.fields.length !== 2)) return null;
  return rows.map((row) => ({ label: row.fields[0].value, value: row.fields[1].value }));
}

function StepDetail({ step, onBack }: { step: ToolStep; onBack: () => void }) {
  const [rawOpen, setRawOpen] = useState(false);
  const pairs = asPairs(step.response);
  return (
    <>
      <Handle />
      <div className={TITLE_ROW}>
        <button type="button" aria-label="Back" onClick={onBack} className={TITLE_ICON}>
          <Icon name="back" size={22} />
        </button>
        <h2 className="truncate font-semibold">{stepName(step)}</h2>
      </div>
      <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-2 leading-[1.5]">
        {step.request.length > 0 && (
          <>
            <p className={PART}>Request</p>
            {step.request.map((group, index) => (
              <Fragment key={index}>
                {group.title !== null && (
                  <p className="mt-4 text-[14px] text-text-secondary">{group.title}</p>
                )}
                {group.fields.map((field, position) => (
                  <div key={position} className="mt-2.5 flex">
                    <span className="w-[110px] shrink-0 pr-3 text-text-secondary [overflow-wrap:anywhere]">
                      {field.label}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {field.value}
                    </span>
                  </div>
                ))}
              </Fragment>
            ))}
          </>
        )}
        {step.response.length > 0 && (
          <>
            <p className={`${PART} ${step.request.length > 0 ? "mt-7" : ""}`}>Response</p>
            {pairs !== null ? (
              <Rows rows={pairs} />
            ) : (
              step.response.map((group, index) => (
                <Fragment key={index}>
                  {group.title !== null && (
                    <p className="mt-4 text-[14px] text-text-secondary">{group.title}</p>
                  )}
                  <Rows rows={group.fields} />
                </Fragment>
              ))
            )}
          </>
        )}
        {step.raw !== null && (
          <>
            <button
              type="button"
              aria-expanded={rawOpen}
              onClick={() => setRawOpen((current) => !current)}
              className="ui-focus mt-[18px] flex items-center gap-2 rounded text-text-secondary"
            >
              <Icon
                name="chevronRight"
                size={15}
                className={`transition-transform duration-150 ${rawOpen ? "rotate-90" : ""}`}
              />
              Raw data
            </button>
            {rawOpen && (
              <pre className="ui-fade-in mt-3 whitespace-pre-wrap font-mono text-[13px] leading-[1.5] text-text-secondary [overflow-wrap:anywhere]">
                {step.raw}
              </pre>
            )}
          </>
        )}
      </div>
    </>
  );
}

function Rows({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <div>
      {rows.map((row, index) => (
        <div
          key={index}
          className="flex justify-between gap-4 border-[var(--m-steps-line)] py-2.5 [&+&]:border-t"
        >
          <span className="min-w-0 max-w-[45%] [overflow-wrap:anywhere]">{row.label}</span>
          <span className="min-w-0 whitespace-pre-wrap text-right [overflow-wrap:anywhere]">{row.value}</span>
        </div>
      ))}
    </div>
  );
}
