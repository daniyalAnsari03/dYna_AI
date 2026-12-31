"use client";

import { t } from "@/lib/businessWords";
import { useEffect, useState } from "react";
import Icon from "@/components/ui/icons";
import { getSentPhoto, type SentFile } from "@/lib/businessWork";

/** A photo in a chat as a picture. Without the network its name stays. */
export default function SentPhoto({ file }: { file: SentFile }) {
  const [address, setAddress] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let open = true;
    let made: string | null = null;
    getSentPhoto(file.id).then(
      (url) => {
        made = url;
        if (open) setAddress(url);
        else URL.revokeObjectURL(url);
      },
      () => open && setGone(true),
    );
    return () => {
      open = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [file.id]);
  if (gone) {
    return (
      <span className="ui-chip max-w-[85%] !bg-bubble">
        <Icon name="image" size={15} />
        <span className="min-w-0 truncate">{t("Photo")}</span>
      </span>
    );
  }
  if (address === null) return <span role="status" aria-label={t("Loading the photo")} className="block h-[180px] w-[180px] rounded-[14px] border border-card-line bg-card-strip" />;
  return (
    <a href={address} target="_blank" rel="noreferrer" className="ui-focus block max-w-[70%] overflow-hidden rounded-[14px] border border-card-line">
      {/* the picture comes from the server with the login, so it cannot go through next/image */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={address} alt={t("Photo you sent")} onError={() => setGone(true)} className="block max-h-[320px] w-auto max-w-full object-contain" />
    </a>
  );
}
