"use client";

import { useEffect, useState } from "react";
import { saveImage, BigImage } from "@/components/panel/ImagePanel";
import { DeskHead, SheetHead, type PanelAction } from "@/components/panel/PanelParts";
import Icon from "@/components/ui/icons";
import Modal from "@/components/ui/Modal";
import type { GalleryImage } from "@/lib/sidePanel";
import { useIsPhone } from "@/lib/useIsPhone";

const ARROW =
  "ui-focus absolute top-1/2 grid size-[38px] -translate-y-1/2 place-items-center rounded-full border border-input-line bg-input active:opacity-75";

/** A picture of the chat, large: a popup on a computer, a sheet from below on a phone. */
export default function PhotoViewer({
  images,
  index,
  onIndex,
  onClose,
}: {
  images: readonly GalleryImage[];
  /** null: closed */
  index: number | null;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const phone = useIsPhone();
  const [saving, setSaving] = useState(false);
  // the last picture stays while the popup goes away
  const [shown, setShown] = useState(index ?? 0);
  if (index !== null && index !== shown) setShown(index);
  const image = images[index ?? shown];
  const count = images.length;

  useEffect(() => {
    if (index === null || count < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") onIndex((index + 1) % count);
      if (event.key === "ArrowLeft") onIndex((index - 1 + count) % count);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, count, onIndex]);

  if (image === undefined) return null;
  const web = /^https?:/i.test(image.url);
  const actions: PanelAction[] = [
    {
      label: "Download",
      icon: "save",
      busy: saving,
      onClick: () => {
        setSaving(true);
        void saveImage(image).finally(() => setSaving(false));
      },
    },
    ...(web
      ? [{ label: "Open in new tab", icon: "external" as const, onClick: () => window.open(image.url, "_blank", "noopener,noreferrer") }]
      : []),
  ];
  const head = { title: image.name, detail: `${(index ?? shown) + 1} of ${count}`, actions, onClose };

  return (
    <Modal
      open={index !== null}
      onClose={onClose}
      label={image.name}
      mobile={phone ? "sheet" : "popup"}
      className={phone ? "" : "flex w-full max-w-[880px] flex-col overflow-hidden rounded-[18px]"}
    >
      {phone ? <SheetHead {...head} /> : <DeskHead {...head} />}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-5 max-lg:items-start [--big:min(640px,calc(100dvh-176px))] max-lg:pb-8 max-lg:[--big:calc(var(--m-high)-140px)]">
        <div className="relative flex h-[var(--big)] min-h-[200px] w-full max-lg:h-auto items-center justify-center">
          <BigImage key={image.url} image={image} />
        </div>
        {count > 1 && (
          <>
            <button type="button" aria-label="Previous image" onClick={() => onIndex(((index ?? 0) - 1 + count) % count)} className={`${ARROW} left-3`}>
              <Icon name="chevronLeft" size={16} />
            </button>
            <button type="button" aria-label="Next image" onClick={() => onIndex(((index ?? 0) + 1) % count)} className={`${ARROW} right-3`}>
              <Icon name="chevronRight" size={16} />
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
