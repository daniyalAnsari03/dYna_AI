"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MobileBar } from "@/components/shell/MobilePage";
import type { IconName } from "@/components/ui/icons";
import { useIsPhone } from "@/lib/useIsPhone";
import IntroScene from "./IntroScene";
import { desk, MIDDLE, PHONE, type IntroLayout } from "./introWire";
import { BOX, BusinessDialog, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";

const titleLines = () => [t("Your team works."), t("AI keeps"), t("the records.")];
const about = () => t("Invite your whole team to one shop. They write what they sold, bought or paid, and AI updates your stock and cash. Nothing is saved until someone presses Allow.");
const TEAM: readonly { icon: IconName; title: string; sub: string }[] = [
  { icon: "chat", get title() { return t("Front desk"); }, get sub() { return t("Reads your message and calls the right helper"); } },
  { icon: "sale", get title() { return t("Sales"); }, get sub() { return t("Writes sales, credit and orders"); } },
  { icon: "box", get title() { return t("Stock"); }, get sub() { return t("Knows what is left and what is finishing"); } },
  { icon: "truck", get title() { return t("Buying"); }, get sub() { return t("Reads supplier bills, even from a photo"); } },
  { icon: "cash", get title() { return t("Accounts"); }, get sub() { return t("Keeps cash, bank, expenses and salaries"); } },
  { icon: "chart", get title() { return t("Reports"); }, get sub() { return t("Shows profit, makes Excel and PDF files"); } },
];

/** The name of the product; it is also the way back to dYna. */
function BackName({ className }: { className: string }) {
  return (
    <Link href="/new" aria-label={t("dYna Business, back to dYna")} className={`ui-focus rounded font-serif text-[26px] leading-none text-text ${className}`}>
      d<span className="text-logo">Y</span>na Business
    </Link>
  );
}

/** Each word sits in its own window, so it can rise out of the line. */
function Title({ lines, className }: { lines: readonly string[]; className: string }) {
  return (
    <h1 aria-label={lines.join(" ")} className={`font-serif tracking-[-.025em] ${className}`}>
      {lines.map((line) => (
        <span key={line} aria-hidden="true" className="block whitespace-nowrap">
          {line.split(" ").map((word, i) => (
            <span key={word} className={`-mb-[.16em] inline-block overflow-hidden pb-[.16em] align-top ${i > 0 ? "ml-[.24em]" : ""}`}>
              <span data-word className="inline-block">
                {word}
              </span>
            </span>
          ))}
        </span>
      ))}
    </h1>
  );
}

const onPhone = () => PHONE;

/** Keeps the picture as large as its place allows, standing on the bottom edge. The layout may use the width that is left. */
function Stage({ layoutFor, className, children }: { layoutFor: (extra: number) => IntroLayout; className: string; children?: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ size: 1, extra: 0, x: 0, y: 0 });
  const layout = useMemo(() => layoutFor(fit.extra), [layoutFor, fit.extra]);
  useLayoutEffect(() => {
    const box = place.current;
    if (!box) return;
    const watch = new ResizeObserver(() => {
      const base = layoutFor(0);
      const size = Math.min(box.clientWidth / base.width, box.clientHeight / base.keep);
      const extra = Math.min(box.clientWidth / size - base.width, MIDDLE);
      setFit({ size, extra, x: (box.clientWidth - layoutFor(extra).width * size) / 2, y: box.clientHeight - base.keep * size });
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [layoutFor]);
  return (
    <div ref={place} className={className}>
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{ width: layout.width, height: layout.height, transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.size})` }}
      >
        <IntroScene layout={layout} />
        {children}
      </div>
    </div>
  );
}

/** The first page of dYna Business, for a person without a business. */
export default function Intro() {
  const phone = useIsPhone();
  const [more, setMore] = useState(false);
  const how = (
    <BusinessDialog open={more} title={t("How it works")} onClose={() => setMore(false)}>
      <p className="leading-[1.5] text-text-secondary">
        {t("Write what happened, or send a photo of a bill. The right helper gets it ready. Nothing is saved until you press Allow.")}
      </p>
      <div className={`${BOX} w-full shrink-0 text-left`}>
        {TEAM.map((one) => (
          <Row key={one.title} left={<IconBox name={one.icon} />} title={one.title} sub={one.sub} />
        ))}
      </div>
      <p className="leading-[1.5] text-text-secondary">{t("Only you and your team can see your shop.")}</p>
    </BusinessDialog>
  );

  if (phone) {
    return (
      <div data-intro="" className="m-panel m-page absolute inset-0 overflow-hidden text-[15px]">
        <MobileBar>
          <BackName className="px-1" />
        </MobileBar>
        <main className="m-sheet flex flex-col overflow-hidden">
          <div className="shrink-0 px-[18px] pt-7">
            <Title lines={[t("Your team works."), t("AI keeps the records.")]} className="text-[clamp(33px,9.8vw,44px)] leading-[1.04]" />
            <p data-rise className="mt-3 text-[15px] leading-[1.5] text-text-secondary">
              {about()}
            </p>
          </div>
          <Stage layoutFor={onPhone} className="relative mt-3 min-h-0 flex-1" />
          <div data-rise className="relative flex shrink-0 gap-2 px-[18px] pb-[max(20px,env(safe-area-inset-bottom))] pt-3">
            <Link href="/business/setup" className={`${MAIN_BTN} min-w-0 flex-1 !px-2 !text-[14.5px]`}>
              {t("Set up your shop")}
            </Link>
            <button type="button" onClick={() => setMore(true)} className={`${GHOST_BTN} min-w-0 flex-1 !bg-card !px-2 !text-[14.5px]`}>
              {t("See how it works")}
            </button>
          </div>
        </main>
        {how}
      </div>
    );
  }

  return (
    <div data-intro="" className="relative h-full w-full overflow-hidden">
      <BackName className="absolute left-[clamp(36px,3vw,56px)] top-[30px] z-[1]" />
      <main>
        <Stage layoutFor={desk} className="absolute inset-0">
          <div className="absolute left-[56px] top-[312px] w-[560px]">
            <Title lines={titleLines()} className="text-[82px] leading-[1.04]" />
            <p data-rise className="mb-8 mt-[26px] max-w-[500px] text-pretty text-[19px] leading-[1.55] text-text-secondary">
              {about()}
            </p>
            <div data-rise className="flex gap-2.5">
              <Link href="/business/setup" className={`${MAIN_BTN} !h-[50px] !rounded-xl !px-7 !text-[16px]`}>
                {t("Set up your shop")}
              </Link>
              <button type="button" onClick={() => setMore(true)} className={`${GHOST_BTN} !h-[50px] !rounded-xl !px-7 !text-[16px]`}>
                {t("See how it works")}
              </button>
            </div>
          </div>
        </Stage>
      </main>
      {how}
    </div>
  );
}
