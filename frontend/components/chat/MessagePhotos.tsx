"use client";

import { useEffect, useState } from "react";
import Skeleton from "@/components/ui/Skeleton";
import Icon from "@/components/ui/icons";
import { getFileDownload } from "@/lib/api";
import type { Photo } from "@/lib/photos";
import PhotoViewer from "./PhotoViewer";

/** A photo of the chat: already in the page, or saved with its message. */
export type MessagePhoto = Photo | { id: string; name: string };

const loaded = new Map<string, string>();

/** The picture itself, read once: its signed link lives only a minute. */
async function readSaved(id: string): Promise<string> {
  const { url } = await getFileDownload(id);
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error("not read");
  const address = URL.createObjectURL(await response.blob());
  loaded.set(id, address);
  return address;
}

function useAddress(photo: MessagePhoto): string | null | "failed" {
  const id = "id" in photo ? photo.id : null;
  const [read, setRead] = useState<string | null>(null);
  useEffect(() => {
    if (id === null || loaded.has(id)) return;
    let open = true;
    readSaved(id).then(
      (address) => open && setRead(address),
      () => open && setRead("failed"),
    );
    return () => {
      open = false;
    };
  }, [id]);
  if ("url" in photo) return photo.url;
  return loaded.get(photo.id) ?? read;
}

function Thumb({ photo, one, onOpen, onAddress }: { photo: MessagePhoto; one: boolean; onOpen: () => void; onAddress: (url: string) => void }) {
  const address = useAddress(photo);
  const ready = address !== null && address !== "failed";
  useEffect(() => {
    if (ready) onAddress(address);
  }, [ready, address, onAddress]);
  const box = one ? "h-[180px] w-[180px]" : "size-[104px]";
  return (
    <button
      type="button"
      aria-label={`View image: ${photo.name}`}
      disabled={!ready}
      onClick={onOpen}
      className={`ui-focus grid shrink-0 place-items-center overflow-hidden rounded-[14px] border border-card-line bg-card-icon-bg text-text-secondary ${box}`}
    >
      {ready ? (
        // eslint-disable-next-line @next/next/no-img-element -- the user's own photo, never through our server
        <img src={address} alt={photo.name} draggable={false} className="size-full object-cover" />
      ) : address === "failed" ? (
        <Icon name="image" size={22} />
      ) : (
        <Skeleton className="size-full" />
      )}
    </button>
  );
}

/** The photos above the words of a message; a press shows one large. */
export default function MessagePhotos({ photos }: { photos: readonly MessagePhoto[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [addresses, setAddresses] = useState<Record<number, string>>({});
  const [remember] = useState(() => {
    const known = new Map<number, (url: string) => void>();
    return (at: number) => {
      let one = known.get(at);
      if (!one) {
        one = (url) => setAddresses((all) => (all[at] === url ? all : { ...all, [at]: url }));
        known.set(at, one);
      }
      return one;
    };
  });
  if (photos.length === 0) return null;
  const ready = photos.map((photo, at) => ({ name: photo.name, url: addresses[at] ?? "" })).filter((image) => image.url !== "");
  return (
    <div className="ml-auto mb-2 flex max-w-[min(80%,460px)] flex-wrap justify-end gap-2 max-lg:max-w-[85%]">
      {photos.map((photo, at) => (
        <Thumb
          key={at}
          photo={photo}
          one={photos.length === 1}
          onOpen={() => setOpen(ready.findIndex((image) => image.url === addresses[at]))}
          onAddress={remember(at)}
        />
      ))}
      <PhotoViewer images={ready} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
    </div>
  );
}
