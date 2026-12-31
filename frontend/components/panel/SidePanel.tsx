"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useSyncExternalStore } from "react";
import Modal, { EASE_OUT, isModalOpen } from "@/components/ui/Modal";
import {
  closeSidePanel,
  sidePanelWidth,
  stepImage,
  useSidePanel,
  type SidePanel as Panel,
} from "@/lib/sidePanel";
import { useSidebarVisibility } from "@/lib/sidebarVisibility";
import { useIsPhone } from "@/lib/useIsPhone";
import { later } from "@/components/ui/later";

// each is loaded when it is opened
const FilePanel = later(() => import("./FilePanel").then((file) => file.default));
const ImagePanel = later(() => import("./ImagePanel").then((file) => file.default));

function subscribeSize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

function useWindowWidth(): number {
  return useSyncExternalStore(subscribeSize, () => window.innerWidth, () => 1440);
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function titleOf(panel: Panel): string {
  return panel.kind === "file" ? panel.file.name : (panel.gallery.images[panel.index]?.name ?? "Image");
}

function Content({ panel, sheet }: { panel: Panel; sheet: boolean }) {
  if (panel.kind === "file") {
    return <FilePanel key={panel.file.id} file={panel.file} sheet={sheet} onClose={closeSidePanel} />;
  }
  return <ImagePanel gallery={panel.gallery} index={panel.index} sheet={sheet} onClose={closeSidePanel} />;
}

/** Images and files beside the chat; on phones a sheet from below. */
export default function SidePanel() {
  const panel = useSidePanel();
  const phone = useIsPhone();
  const reducedMotion = useReducedMotion();
  const sidebar = useSidebarVisibility();
  const space = useWindowWidth() - (sidebar ? 300 : 0);
  const open = panel !== null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : null;
      if (step !== null && !isTyping(event.target) && (phone || !isModalOpen())) {
        event.preventDefault();
        stepImage(step);
      }
      // the sheet on phones closes itself
      if (event.key === "Escape" && !phone && !isModalOpen()) {
        event.preventDefault();
        closeSidePanel();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, phone]);

  if (phone) {
    return (
      <Modal
        open={open}
        onClose={closeSidePanel}
        label={panel === null ? undefined : titleOf(panel)}
        mobile="sheet"
        sheetLeave={0.26}
        fill={panel?.kind === "file"}
      >
        {panel !== null && <Content panel={panel} sheet />}
      </Modal>
    );
  }
  const width = panel === null ? 0 : sidePanelWidth(panel.kind, space);
  return (
    <AnimatePresence initial={false}>
      {panel !== null && (
        <motion.aside
          key="side-panel"
          aria-label={titleOf(panel)}
          initial={{ marginRight: -width }}
          animate={{ marginRight: 0, transition: { duration: reducedMotion ? 0.01 : 0.36, ease: EASE_OUT } }}
          exit={{ marginRight: -width, transition: { duration: reducedMotion ? 0.01 : 0.26, ease: EASE_OUT } }}
          style={{ width }}
          className="relative z-10 flex h-full shrink-0 flex-col border-l border-[var(--m-steps-line)] bg-[var(--m-steps)] text-text"
        >
          <Content panel={panel} sheet={false} />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
