"use client";

import { motion, useReducedMotion } from "framer-motion";
import Icon from "@/components/ui/icons";
import Switch from "@/components/ui/Switch";
import { CHAT_COPY, EASE } from "./constants";

type ApprovalNeededCardProps = {
  requireApproval: boolean;
  onToggleApproval: () => void;
  onContinue: () => void;
  onCancel: () => void;
};

export default function ApprovalNeededCard({
  requireApproval,
  onToggleApproval,
  onContinue,
  onCancel,
}: ApprovalNeededCardProps) {
  const reducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.35, ease: EASE }}
      className="ui-tile mb-3"
    >
      <h3 className="text-[14px] font-semibold">
        {CHAT_COPY.approvalCardTitle}
      </h3>
      <p className="mt-[5px] text-[13px] text-text-secondary">
        {CHAT_COPY.approvalCardText}
      </p>

      <button
        type="button"
        role="switch"
        aria-checked={requireApproval}
        onClick={onToggleApproval}
        className="ui-focus mt-3 flex h-[44px] w-full items-center gap-3 rounded-[9px] px-2.5 text-left text-[14px] transition-colors duration-150 hover:bg-sel"
      >
        <Icon name="shield" />
        <span className="flex-1">{CHAT_COPY.approval}</span>
        <Switch on={requireApproval} />
      </button>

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
          disabled={!requireApproval}
          className="ui-btn"
        >
          {CHAT_COPY.continue}
        </button>
      </div>
    </motion.div>
  );
}
