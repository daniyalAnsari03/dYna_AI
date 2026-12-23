"use client";

import Icon from "@/components/ui/icons";
import { openImages, useSidePanel, type Gallery } from "@/lib/sidePanel";

/** Opens the image of a row beside the chat; it stays lit while it is open. */
export default function ViewImageButton({
  gallery,
  index,
  count = 1,
}: {
  gallery: Gallery;
  /** first image of this cell in the gallery */
  index: number;
  /** a cell can hold several images */
  count?: number;
}) {
  const panel = useSidePanel();
  const open =
    panel?.kind === "images" &&
    panel.gallery.key === gallery.key &&
    panel.index >= index &&
    panel.index < index + count;
  const name = gallery.images[index]?.name;
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label={name ? `View image: ${name}` : "View image"}
      onClick={() => openImages(gallery, index)}
      className={`ui-focus relative inline-flex h-[30px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-[8px] px-[11px] align-middle text-[13px] font-normal leading-none transition-colors duration-150 max-lg:h-7 max-lg:gap-1.5 max-lg:px-[9px] max-lg:text-[12px] max-lg:after:absolute max-lg:after:-inset-x-1 max-lg:after:-inset-y-1.5 max-lg:after:content-[''] ${
        open ? "bg-btn text-btn-text" : "bg-card-icon-bg text-text hover:bg-sel-hover"
      }`}
    >
      <Icon name="image" size={15} className="max-lg:size-3.5" />
      View image
    </button>
  );
}
