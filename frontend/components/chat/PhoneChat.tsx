"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { DynaMark } from "@/components/dyna-brand";
import { useShell } from "@/components/shell/AppShell";
import MobileNav from "@/components/shell/MobileNav";
import { RoundButton } from "@/components/shell/MobilePage";
import Icon from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import { EASE_OUT } from "@/components/ui/Modal";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { openPanel } from "@/lib/panels";
import type { DisplayTask } from "@/lib/taskPreferences";
import { CHAT_COPY } from "./constants";
import TaskMenu from "./TaskMenu";

type PhoneChatProps = {
  inChat: boolean;
  /** asked on this page just now: the chat grows here instead of sliding in */
  live: boolean;
  title: string;
  /** the connector this chat used */
  connector: { name: string; mcp: boolean } | null;
  task: DisplayTask | null;
  menuOpen: boolean;
  onNewTask: () => void;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onShare: () => void;
  onLock: () => void;
  messages: ReactNode;
  /** the input with what belongs right above and below it */
  footer: ReactNode;
};

/** The empty chat and the open chat on a phone; the input moves only for the keyboard. */
export default function PhoneChat({
  inChat,
  live,
  title,
  connector,
  task,
  menuOpen,
  onNewTask,
  onPin,
  onRename,
  onDelete,
  onShare,
  onLock,
  messages,
  footer,
}: PhoneChatProps) {
  const reducedMotion = useReducedMotion();
  const { openDrawer } = useShell();
  const slides = !live && !reducedMotion;
  const time = (seconds: number) => ({ duration: reducedMotion ? 0.01 : seconds, ease: EASE_OUT });
  const pair = "ui-focus grid h-11 w-[46px] place-items-center bg-m-round active:opacity-75";

  return (
    <div className="m-page m-above-keyboard absolute inset-0 overflow-hidden text-[16px]">
      <div inert={inChat} className="absolute inset-0">
        <div className="absolute inset-x-4 top-[var(--m-top)] flex justify-between">
          <RoundButton icon="menu" label={CHAT_COPY.menu} onClick={openDrawer} />
          <RoundButton icon="search" label="Search" onClick={() => openPanel("search")} />
        </div>
        <div className="m-sheet [container-type:size]">
          <motion.div
            initial={false}
            // the logo makes room for the open "+" menu
            animate={{ y: menuOpen ? "calc(110px - (100cqh - 259px) * 0.4515)" : "0px" }}
            transition={time(0.24)}
            className="absolute inset-x-0 top-[max(24px,calc((100cqh-259px)*0.4515))] flex flex-col items-center"
          >
            <div className="-my-1">
              <DynaMark size={62} intro />
            </div>
            <LogoText size={42} ai={22} className="mt-3.5 block" />
          </motion.div>
        </div>
      </div>

      <AnimatePresence initial={false} custom={slides}>
        {inChat && (
          <motion.div
            key="chat"
            className="absolute inset-0"
            initial="away"
            animate="here"
            exit="gone"
          >
            <motion.div
              aria-hidden="true"
              className="absolute inset-0 bg-black"
              variants={{
                away: { opacity: 0 },
                here: { opacity: slides ? 0.3 : 0, transition: time(0.3) },
                gone: { opacity: 0, transition: time(0.3) },
              }}
            />
            <motion.div
              className="m-page absolute inset-0"
              variants={{
                away: slides ? { x: "100%" } : { opacity: 0 },
                here: { x: 0, opacity: 1, transition: time(slides ? 0.3 : 0.28) },
                gone: reducedMotion
                  ? { opacity: 0, transition: time(0) }
                  : { x: "100%", transition: time(0.3) },
              }}
            >
              <header className="absolute inset-x-2 top-[var(--m-top)] z-[4] flex h-11 items-center">
                <RoundButton icon="back" label="Back" onClick={onNewTask} />
                <div className={`ml-3 min-w-0 flex-1 pr-[21px] ${connector === null ? "" : "self-start pt-1"}`}>
                  {title === "" ? (
                    <DelayedSkeleton>
                      <Skeleton className="h-4 w-[60%]" />
                    </DelayedSkeleton>
                  ) : (
                    <h1 className="truncate font-semibold">{title}</h1>
                  )}
                  {connector !== null && (
                    <p className="ui-fade-in mt-1 flex items-center gap-1.5 text-[13px] text-text-secondary">
                      <Icon name={connector.mcp ? "node" : "database"} size={13} />
                      <span className="min-w-0 truncate">{connector.name}</span>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <button
                    type="button"
                    aria-label={CHAT_COPY.newTask}
                    onClick={onNewTask}
                    className={`${pair} ${task ? "rounded-[22px_6px_6px_22px]" : "rounded-[22px]"}`}
                  >
                    <Icon name="compose" size={19} />
                  </button>
                  {task && (
                    <TaskMenu
                      align="end"
                      task={task}
                      onPin={onPin}
                      onRename={onRename}
                      onDelete={onDelete}
                      onShare={onShare}
                      onLock={onLock}
                      triggerClassName={`${pair} rounded-[6px_22px_22px_6px]`}
                    >
                      <Icon name="dotsVertical" size={19} />
                    </TaskMenu>
                  )}
                </div>
              </header>
              <div className="m-sheet flex flex-col">{messages}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="m-input-place absolute inset-x-4 bottom-20 z-[5]">{footer}</div>
      <MobileNav active="chat" />
    </div>
  );
}
