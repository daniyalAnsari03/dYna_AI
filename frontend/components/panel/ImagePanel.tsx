"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/ui/icons";
import Skeleton from "@/components/ui/Skeleton";
import { stepImage, openImages, type Gallery, type GalleryImage } from "@/lib/sidePanel";
import { DeskHead, PanelNote, SheetHead, type PanelAction } from "./PanelParts";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

function openInNewTab(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Saves the image itself; a site that does not allow this opens in a new tab. */
export async function saveImage(image: GalleryImage): Promise<void> {
  try {
    const response = await fetch(image.url, { credentials: "omit", referrerPolicy: "no-referrer" });
    const blob = await response.blob();
    if (!response.ok || !blob.type.startsWith("image/")) throw new Error("not an image");
    const ending = TYPES[blob.type] ?? blob.type.slice(6).replace(/[^a-z0-9]/g, "");
    const address = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = address;
    anchor.download = `${image.name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "image"}.${ending}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(address), 10_000);
  } catch {
    openInNewTab(image.url);
  }
}

/** The big image, as large as it fits; a small one is not blown up. */
export function BigImage({ image }: { image: GalleryImage }) {
  const [state, setState] = useState<{ width: number; height: number } | "loading" | "failed">("loading");
  if (state === "failed") return <PanelNote>Could not load this image.</PanelNote>;
  const size = typeof state === "string" ? null : state;
  return (
    <>
      {state === "loading" && <Skeleton className="absolute inset-0 rounded-[14px] max-lg:rounded-[18px]" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- any address of the user's own data, never through our server */}
      <img
        src={image.url}
        alt={image.name}
        referrerPolicy="no-referrer"
        decoding="async"
        draggable={false}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          // an SVG without a size of its own reports none
          setState({ width: naturalWidth || 400, height: naturalHeight || 400 });
        }}
        onError={() => setState("failed")}
        className={`rounded-[14px] object-contain max-lg:rounded-[18px] ${size === null ? "max-h-full max-w-full opacity-0" : "ui-fade-in"}`}
        style={
          size === null
            ? undefined
            : {
                aspectRatio: `${size.width} / ${size.height}`,
                width: `min(100%, ${size.width * 2}px, calc(var(--big) * ${size.width / size.height}))`,
              }
        }
      />
    </>
  );
}

function SmallImage({ image, on, onSelect }: { image: GalleryImage; on: boolean; onSelect: () => void }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [on]);
  return (
    <button
      ref={ref}
      type="button"
      aria-label={image.name}
      aria-current={on}
      onClick={onSelect}
      className={`grid size-[84px] shrink-0 scroll-mx-1 place-items-center overflow-hidden rounded-[10px] bg-card-icon-bg text-text-secondary transition-opacity duration-150 max-lg:size-[62px] ${
        on
          ? "outline-2 outline-offset-2 outline-btn"
          : "opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-outline"
      }`}
    >
      {failed ? (
        <Icon name="image" size={20} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- see above
        <img
          src={image.url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      )}
    </button>
  );
}

const ARROW =
  "ui-focus absolute top-1/2 grid size-[38px] -translate-y-1/2 place-items-center rounded-full border border-input-line bg-input active:opacity-75";

/** The images of one table column, one at a time. */
export default function ImagePanel({
  gallery,
  index,
  sheet,
  onClose,
}: {
  gallery: Gallery;
  index: number;
  sheet: boolean;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const image = gallery.images[index];
  if (image === undefined) return null;
  const many = gallery.images.length > 1;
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
    { label: "Open in new tab", icon: "external", onClick: () => openInNewTab(image.url) },
  ];
  const count = `${index + 1} of ${gallery.images.length}`;
  const head = {
    title: image.name,
    detail: gallery.group === null ? count : `${gallery.group} · ${count}`,
    actions,
    onClose,
  };
  return (
    <>
      {sheet ? <SheetHead {...head} /> : <DeskHead {...head} />}
      <div className="chat-scrollbar flex min-h-0 flex-1 flex-col justify-center gap-5 overflow-y-auto p-5 [--big:min(560px,calc(100dvh-208px))] max-lg:justify-start max-lg:pt-3.5 max-lg:[--big:min(536px,calc(100dvh-var(--m-top)-196px))]">
        <div className="relative flex h-[var(--big)] min-h-[200px] shrink-0 items-center justify-center">
          <BigImage key={image.url} image={image} />
          {many && (
            <>
              <button type="button" aria-label="Previous image" onClick={() => stepImage(-1)} className={`${ARROW} left-3 max-lg:left-2.5`}>
                <Icon name="chevronLeft" size={16} />
              </button>
              <button type="button" aria-label="Next image" onClick={() => stepImage(1)} className={`${ARROW} right-3 max-lg:right-2.5`}>
                <Icon name="chevronRight" size={16} />
              </button>
            </>
          )}
        </div>
        {many && (
          <div className="chat-scrollbar -m-1 flex shrink-0 gap-[15px] overflow-x-auto p-1 max-lg:gap-[10.5px]">
            {gallery.images.map((item, position) => (
              <SmallImage
                key={`${position}:${item.url}`}
                image={item}
                on={position === index}
                onSelect={() => openImages(gallery, position)}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
