"use client";

import { Suspense, useCallback, useEffect, useId, useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";

export type SectionLayoutItem = {
  id: string;
  label: string;
  icon?: LucideIcon;
  badge?: number;
};

type SectionLayoutProps = {
  title: string;
  subtitle?: string;
  headerActions?: ReactNode;
  sections: SectionLayoutItem[];
  activeId: string;
  onChange: (id: string) => void;
  children: ReactNode;
  panelTitle?: string;
  panelActions?: ReactNode;
};

export function resolveSectionId(sections: SectionLayoutItem[], value: string | null): string {
  if (value && sections.some((section) => section.id === value)) {
    return value;
  }
  return sections[0]?.id ?? "";
}

function SectionLayoutInner({
  title,
  subtitle,
  headerActions,
  sections,
  activeId,
  onChange,
  children,
  panelTitle,
  panelActions,
}: SectionLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const resolvedActiveId = useMemo(
    () => resolveSectionId(sections, activeId),
    [activeId, sections],
  );

  const setActive = useCallback(
    (id: string) => {
      if (id === resolvedActiveId) return;
      onChange(id);
      const params = new URLSearchParams(searchParams.toString());
      params.set("section", id);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [onChange, pathname, resolvedActiveId, router, searchParams],
  );

  useEffect(() => {
    const fromUrl = searchParams.get("section");
    const resolved = resolveSectionId(sections, fromUrl);
    if (resolved && resolved !== resolvedActiveId) {
      onChange(resolved);
    }
  }, [onChange, resolvedActiveId, searchParams, sections]);

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    const delta = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
    const nextIndex = (index + delta + sections.length) % sections.length;
    const next = sections[nextIndex];
    tabRefs.current[nextIndex]?.focus();
    if (next) setActive(next.id);
  }

  const activeSection = sections.find((section) => section.id === resolvedActiveId) ?? sections[0];
  const tablistId = `${baseId}-tablist`;
  const panelId = `${baseId}-panel`;

  const renderTab = (section: SectionLayoutItem, index: number, orientation: "vertical" | "horizontal") => {
    const selected = section.id === resolvedActiveId;
    const Icon = section.icon;
    return (
      <button
        key={section.id}
        ref={(node) => {
          tabRefs.current[index] = node;
        }}
        id={`${baseId}-tab-${section.id}`}
        role="tab"
        type="button"
        aria-selected={selected}
        aria-controls={panelId}
        tabIndex={selected ? 0 : -1}
        onClick={() => setActive(section.id)}
        onKeyDown={(event) => onTabKeyDown(event, index)}
        className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue motion-reduce:transition-none ${
          orientation === "horizontal" ? "shrink-0 whitespace-nowrap" : "w-full"
        } ${selected ? "bg-chip-bg text-chip-text" : "text-text-secondary hover:bg-hover-fill hover:text-text-heading"}`}
      >
        {Icon ? <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" /> : null}
        <span className="min-w-0 flex-1 truncate">{section.label}</span>
        {typeof section.badge === "number" && section.badge > 0 ? (
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-none ${
              selected ? "bg-bg/20 text-chip-text" : "bg-chip-bg text-chip-text"
            }`}
          >
            {section.badge}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="flex min-w-0 flex-col">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] font-semibold leading-tight text-text-heading md:text-4xl">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-2 text-[15px] leading-relaxed text-text-secondary">{subtitle}</p>
          ) : null}
        </div>
        {headerActions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{headerActions}</div> : null}
      </header>

      <div
        role="tablist"
        aria-label={`${title} sections`}
        aria-orientation="horizontal"
        id={`${tablistId}-mobile`}
        className="mt-6 flex gap-1 overflow-x-auto pb-1 lg:hidden"
      >
        {sections.map((section, index) => renderTab(section, index, "horizontal"))}
      </div>

      <div className="mt-6 flex min-w-0 gap-6">
        <div
          role="tablist"
          aria-label={`${title} sections`}
          aria-orientation="vertical"
          id={tablistId}
          className="hidden w-[220px] shrink-0 flex-col gap-[2px] self-start lg:sticky lg:top-6 lg:flex"
        >
          {sections.map((section, index) => renderTab(section, index, "vertical"))}
        </div>

        <section
          id={panelId}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${resolvedActiveId}`}
          className="min-w-0 flex-1 rounded-xl border-[0.5px] border-border bg-card p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-[0.5px] border-border pb-4">
            <h2 className="text-[15px] font-medium text-text-heading">
              {panelTitle ?? activeSection?.label ?? ""}
            </h2>
            {panelActions ? <div className="flex flex-wrap items-center gap-2">{panelActions}</div> : null}
          </div>
          <div className="mt-4 min-w-0">{children}</div>
        </section>
      </div>
    </div>
  );
}


export default function SectionLayout(props: SectionLayoutProps) {
  return (
    <Suspense fallback={null}>
      <SectionLayoutInner {...props} />
    </Suspense>
  );
}
