"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "@/components/ui/PageLink";
import { useEffect, useRef, useState } from "react";
import ConnectorLogo from "@/components/connectors/ConnectorLogo";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import Icon, { type IconName } from "@/components/ui/icons";
import { useMenuMotion } from "@/components/ui/PopMenu";
import Switch from "@/components/ui/Switch";
import { getEngine } from "@/lib/engine";
import { useConnectorSwitches } from "@/lib/useConnectors";
import { CHAT_COPY, TOOL_OPTIONS, type ToolName } from "./constants";

type ToolsMenuProps = {
  tools: ToolName[];
  onToggleTool: (name: ToolName) => void;
  requireApproval: boolean;
  onToggleApproval: () => void;
  /**
   * "below": under the whole input (empty chat); "above": over the button;
   * "phone": over the button, as the menu of the models; the connectors open in the same box.
   * The nearest positioned parent is the anchor.
   */
  placement: "below" | "above" | "phone";
  iconSize: number;
  triggerClassName?: string;
  /** opens the file window of the device; not given: no photos */
  onAddPhotos?: () => void;
};

const MENU_HEIGHT = 312;
/** between the button and the menu on a phone, and to the edge of the screen: as the menu of the models */
const PHONE_GAP = 8;

function PhoneCheck({
  icon,
  label,
  on,
  onToggle,
}: {
  icon: IconName;
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={onToggle}
      className="m-pop-row"
    >
      <Icon name={icon} size={20} />
      <span className="flex-1">{label}</span>
      {on && <Icon name="check" size={17} />}
    </button>
  );
}

export default function ToolsMenu({
  tools,
  onToggleTool,
  requireApproval,
  onToggleApproval,
  placement,
  iconSize,
  triggerClassName = "",
  onAddPhotos,
}: ToolsMenuProps) {
  const [open, setOpen] = useState(false);
  const [showConnectors, setShowConnectors] = useState(false);
  const [up, setUp] = useState(placement !== "below");
  const phone = placement === "phone";
  const [room, setRoom] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuMotion = useMenuMotion(up ? "bottom" : "top", phone);
  const subMotion = useMenuMotion("bottom");
  const connectors = useConnectorSwitches(open);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // the keyboard comes and goes under an open menu
  useEffect(() => {
    if (!open || !phone) return;
    const fit = () => setRoom((triggerRef.current?.getBoundingClientRect().top ?? 0) - 2 * PHONE_GAP);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, phone]);

  const toggleOpen = () => {
    if (!open) {
      setRoom((triggerRef.current?.getBoundingClientRect().top ?? 0) - 2 * PHONE_GAP);
      setShowConnectors(false);
      if (placement === "below") {
        const rect = triggerRef.current?.getBoundingClientRect();
        setUp(rect !== undefined && window.innerHeight - rect.bottom < MENU_HEIGHT + 60);
      }
    }
    setOpen((current) => !current);
  };

  return (
    <div className={placement === "below" ? "shrink-0" : "relative shrink-0"}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={CHAT_COPY.addTools}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggleOpen}
        className={`ui-focus rounded-full ${phone ? "" : "block"} ${triggerClassName}`}
      >
        <Icon name="plus" size={iconSize} />
      </button>
      <AnimatePresence>
        {open && phone && (
          <motion.div
            ref={menuRef}
            role="menu"
            {...menuMotion}
            style={{ transformOrigin: "bottom left", bottom: `calc(100% + ${PHONE_GAP}px)`, maxHeight: room }}
            className="m-pop chat-scrollbar absolute left-0 z-50 w-56 overflow-y-auto overscroll-contain text-[16px]"
          >
            {showConnectors ? (
              <div key="connectors" className="ui-fade-in">
                <button
                  type="button"
                  aria-label="Back"
                  onClick={() => setShowConnectors(false)}
                  className="m-pop-row"
                >
                  <Icon name="back" size={20} />
                  <span className="flex-1">Connectors</span>
                </button>
                <div className="mx-[18px] my-[7px] border-t border-[var(--m-pop-divider)]" />
                <div className="chat-scrollbar max-h-[235px] overflow-y-auto">
                  {connectors.rows.map((row) => {
                    const on = connectors.isOn(row);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={on}
                        disabled={row.status !== "connected"}
                        onClick={() => connectors.toggle(row)}
                        className="m-pop-row"
                      >
                        <ConnectorLogo row={row} size={20} />
                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                        <Switch on={on} />
                      </button>
                    );
                  })}
                  {connectors.rows.length === 0 &&
                    (connectors.loaded ? (
                      <p className="flex h-[47px] items-center px-4 text-text-secondary">
                        No connectors yet
                      </p>
                    ) : (
                      <DelayedSkeleton>
                        <div className="flex h-[47px] items-center gap-3 px-4">
                          <Skeleton className="size-5" />
                          <Skeleton className="h-3.5 w-[88px]" />
                          <Skeleton className="ml-auto h-[22px] w-[38px] !rounded-xl" />
                        </div>
                      </DelayedSkeleton>
                    ))}
                </div>
                <div className="mx-[18px] my-[7px] border-t border-[var(--m-pop-divider)]" />
                <Link href="/connectors" role="menuitem" className="m-pop-row">
                  <Icon name="gear" size={20} />
                  Manage connectors
                </Link>
              </div>
            ) : (
              <div key="tools" className="ui-fade-in">
                {onAddPhotos && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onAddPhotos();
                    }}
                    className="m-pop-row"
                  >
                    <Icon name="image" size={20} />
                    <span className="flex-1">Add photos</span>
                  </button>
                )}
                {TOOL_OPTIONS.map((tool) => (
                  <PhoneCheck
                    key={tool.name}
                    icon={tool.icon}
                    label={tool.name}
                    on={tools.includes(tool.name)}
                    onToggle={() => onToggleTool(tool.name)}
                  />
                ))}
                <div className="mx-[18px] my-[7px] border-t border-[var(--m-pop-divider)]" />
                <PhoneCheck
                  icon="shield"
                  label={CHAT_COPY.approval}
                  on={requireApproval}
                  onToggle={onToggleApproval}
                />
                {getEngine() === "ts" && (
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    onClick={() => setShowConnectors(true)}
                    className="m-pop-row"
                  >
                    <Icon name="plug" size={20} />
                    <span className="flex-1">Connectors</span>
                    <Icon name="chevronRight" size={16} className="text-text-secondary" />
                  </button>
                )}
              </div>
            )}
          </motion.div>
        )}
        {open && !phone && (
          <motion.div
            ref={menuRef}
            {...menuMotion}
            style={{ transformOrigin: up ? "bottom left" : "top left" }}
            className={`absolute left-[-1px] z-50 text-[15px] ${
              up ? "bottom-[calc(100%+12px)]" : "top-[calc(100%+12px)]"
            }`}
          >
            <div role="menu" className="ui-pop w-[220px]">
              {onAddPhotos && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onAddPhotos();
                    }}
                    className="ui-it"
                  >
                    <Icon name="image" />
                    <span className="flex-1">Add photos</span>
                  </button>
                  <div className="mx-2.5 my-1.5 border-t border-menu-divider-inset" />
                </>
              )}
              {TOOL_OPTIONS.map((tool) => {
                const on = tools.includes(tool.name);
                return (
                  <button
                    key={tool.name}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    onClick={() => onToggleTool(tool.name)}
                    className="ui-it"
                  >
                    <Icon name={tool.icon} />
                    <span className="flex-1">{tool.name}</span>
                    {on && <Icon name="check" size={16} />}
                  </button>
                );
              })}
              <div className="mx-2.5 my-1.5 border-t border-menu-divider-inset" />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={requireApproval}
                onClick={onToggleApproval}
                className="ui-it"
              >
                <Icon name="shield" />
                <span className="flex-1">{CHAT_COPY.approval}</span>
                {requireApproval && <Icon name="check" size={16} />}
              </button>
              {getEngine() === "ts" && (
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={showConnectors}
                  onClick={() => setShowConnectors((current) => !current)}
                  className={`ui-it ${showConnectors ? "is-on" : ""}`}
                >
                  <Icon name="plug" />
                  <span className="flex-1">Connectors</span>
                  <Icon name="chevronRight" size={16} />
                </button>
              )}
            </div>

            <AnimatePresence>
              {showConnectors && (
                <motion.div
                  role="menu"
                  aria-label="Connectors"
                  {...subMotion}
                  style={{ transformOrigin: "bottom left" }}
                  className={`ui-pop absolute left-[226px] w-[220px] ${up ? "bottom-0" : "bottom-[-15px]"}`}
                >
                  <div className="chat-scrollbar max-h-[228px] overflow-y-auto">
                    {connectors.rows.map((row) => {
                      const on = connectors.isOn(row);
                      const usable = row.status === "connected";
                      return (
                        <button
                          key={row.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={on}
                          disabled={!usable}
                          title={usable ? row.name : `${row.name}: not connected`}
                          onClick={() => connectors.toggle(row)}
                          className="ui-it"
                        >
                          <ConnectorLogo row={row} size={18} />
                          <span className="min-w-0 flex-1 truncate">{row.name}</span>
                          <Switch on={on} />
                        </button>
                      );
                    })}
                    {connectors.rows.length === 0 &&
                      (connectors.loaded ? (
                        <p className="flex h-[38px] items-center px-2.5 text-[14px] text-text-secondary">
                          No connectors yet
                        </p>
                      ) : (
                        <DelayedSkeleton>
                          <div className="flex h-[38px] items-center gap-3 px-2.5">
                            <Skeleton className="size-[18px]" />
                            <Skeleton className="h-3 w-[88px]" />
                            <Skeleton className="ml-auto h-[20px] w-[34px] !rounded-xl" />
                          </div>
                        </DelayedSkeleton>
                      ))}
                  </div>
                  <div className="mx-2.5 my-1.5 border-t border-menu-divider-inset" />
                  <Link href="/connectors" role="menuitem" className="ui-it">
                    <Icon name="gear" />
                    Manage connectors
                  </Link>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
