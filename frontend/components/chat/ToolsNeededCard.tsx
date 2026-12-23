"use client";

import { motion, useReducedMotion } from "framer-motion";
import Icon, { type IconName } from "@/components/ui/icons";
import Switch from "@/components/ui/Switch";
import { CHAT_COPY, EASE, TOOL_OPTIONS, type ToolName } from "./constants";

const TOOL_ORDER: ToolName[] = [
  CHAT_COPY.search.name,
  CHAT_COPY.files.name,
  CHAT_COPY.code.name,
  CHAT_COPY.email.name,
];

function ToolToggleChip({
  title,
  icon,
  checked,
  needed,
  onToggle,
}: {
  title: ToolName;
  icon: IconName;
  checked: boolean;
  needed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="ui-focus flex h-[44px] w-full items-center gap-3 rounded-[9px] px-2.5 text-left text-[14px] transition-colors duration-150 hover:bg-sel"
    >
      <Icon name={icon} />
      <span className="min-w-0 flex-1">{title}</span>
      {needed && (
        <span className="rounded-full border border-outline px-2 py-0.5 text-[11px] text-text-secondary">
          {checked ? CHAT_COPY.toolReadyLabel : CHAT_COPY.toolNeededLabel}
        </span>
      )}
      <Switch on={checked} />
    </button>
  );
}

type ToolsNeededCardProps = {
  neededTools: ToolName[];
  tools: ToolName[];
  requireApproval: boolean;
  onToggleTool: (name: ToolName) => void;
  onToggleApproval: () => void;
  onContinue: () => void;
  onCancel: () => void;
};

export default function ToolsNeededCard({
  neededTools,
  tools,
  requireApproval,
  onToggleTool,
  onToggleApproval,
  onContinue,
  onCancel,
}: ToolsNeededCardProps) {
  const reducedMotion = useReducedMotion();
  const disabled = neededTools.some((tool) => !tools.includes(tool));

  return (
    <motion.div
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.35, ease: EASE }}
      className="ui-tile mb-3"
    >
      <h3 className="text-[14px] font-semibold">
        {CHAT_COPY.toolsNeededTitle}
      </h3>
      <p className="mt-[5px] text-[13px] text-text-secondary">
        {CHAT_COPY.toolsNeededSubtitle}
      </p>

      <div className="mt-3 flex flex-col">
        {TOOL_ORDER.map((toolName) => {
          const tool = TOOL_OPTIONS.find((option) => option.name === toolName);
          if (!tool) return null;
          const needed = neededTools.includes(toolName);
          const checked = tools.includes(toolName);
          return (
            <ToolToggleChip
              key={toolName}
              title={toolName}
              icon={tool.icon}
              checked={checked}
              needed={needed}
              onToggle={() => onToggleTool(toolName)}
            />
          );
        })}
      </div>

      {neededTools.includes(CHAT_COPY.email.name) && (
        <button
          type="button"
          role="switch"
          aria-checked={requireApproval}
          onClick={onToggleApproval}
          className="ui-focus mt-1 flex h-[44px] w-full items-center gap-3 rounded-[9px] px-2.5 text-left text-[14px] transition-colors duration-150 hover:bg-sel"
        >
          <Icon name="shield" />
          <span className="flex-1">{CHAT_COPY.approval}</span>
          <Switch on={requireApproval} />
        </button>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="ui-ghost"
        >
          {CHAT_COPY.cancel}
        </button>
        <button
          type="button"
          onClick={onContinue}
          disabled={disabled}
          className="ui-btn"
        >
          {CHAT_COPY.continue}
        </button>
      </div>
    </motion.div>
  );
}
