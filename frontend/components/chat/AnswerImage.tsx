"use client";

import { createContext, useContext, useState } from "react";
import Icon from "@/components/ui/icons";
import type { GalleryImage } from "@/lib/sidePanel";
import PhotoViewer from "./PhotoViewer";

/** All pictures of one reply, so the large view can go from one to the next. */
export const AnswerImages = createContext<readonly GalleryImage[]>([]);

/** The pictures written in a reply. */
export function imagesOf(content: string): GalleryImage[] {
  return [...content.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)[^)]*\)/g)].map(([, alt, url]) => ({ url, name: alt || "Image" }));
}

/** A picture in a reply; a press shows it large. */
export default function AnswerImage({ src, alt }: { src: string; alt: string }) {
  const all = useContext(AnswerImages);
  const [open, setOpen] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const at = all.findIndex((image) => image.url === src);
  const images = at < 0 ? [{ url: src, name: alt || "Image" }] : all;
  if (failed) {
    return (
      <a href={src} target="_blank" rel="noopener noreferrer" className="ui-focus inline-flex items-center gap-1.5 rounded-sm">
        <Icon name="image" size={15} />
        {alt || "Image"}
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label={alt ? `View image: ${alt}` : "View image"}
        onClick={() => setOpen(Math.max(at, 0))}
        className="ui-focus my-1 mr-2 inline-block h-[170px] max-w-full overflow-hidden rounded-[14px] border border-card-line bg-card-icon-bg align-top max-lg:h-[132px]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a web picture, never through our server */}
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="h-full w-auto min-w-[120px] max-w-[min(300px,100%)] object-cover"
        />
      </button>
      <PhotoViewer images={images} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
    </>
  );
}
