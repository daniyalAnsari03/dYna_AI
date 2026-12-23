import type { ReactNode } from "react";
import PageShell from "./PageShell";

type PlaceholderPageProps = {
  title: string;
  phase: number;
  feature: number;
  children?: ReactNode;
};

/** A not-built-yet route in the Advanced navigation shell. */
export default function PlaceholderPage({
  title,
  phase,
  feature,
  children,
}: PlaceholderPageProps) {
  return (
    <PageShell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] font-semibold leading-tight text-text-heading md:text-4xl">
            {title}
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-text-secondary">
            {`Not built yet. Planned for Advanced Phase ${phase}, Feature ${feature}.`}
          </p>
        </div>
      </div>
      {children}
    </PageShell>
  );
}
