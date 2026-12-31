"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

/** Handlers that load a page when somebody is about to open it, and not before. */
export function useReady(): (href: string) => { onPointerEnter: () => void; onPointerDown: () => void; onFocus: () => void } {
  const router = useRouter();
  return (href) => {
    const ready = () => router.prefetch(href);
    return { onPointerEnter: ready, onPointerDown: ready, onFocus: ready };
  };
}

/** A link to a page of the app. Opening the app loads only the open page; this one comes when it is wanted. */
export default function PageLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & { href: string }) {
  const ready = useReady();
  return <Link href={href} prefetch={false} {...ready(href)} {...rest} />;
}
