"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MobileBar } from "@/components/shell/MobilePage";
import type { IconName } from "@/components/ui/icons";
import { useIsPhone } from "@/lib/useIsPhone";
import IntroScene from "./IntroScene";
import { DESK, PHONE, type IntroLayout } from "./introWire";
import { BOX, BusinessDialog, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";

const TITLE_LINES = ["Meet the team", "behind", "your shop."];
const ABOUT = "One AI team for sales, stock, buying and accounts. You send a message, they do the work, and you approve every save.";
const TEAM: readonly { icon: IconName; title: string; sub: string }[] = [
  { icon: "chat", title: "Front desk", sub: "Reads your message and calls the right helper" },
  { icon: "sale", title: "Sales", sub: "Writes sales, udhaar and orders" },
  { icon: "box", title: "Stock", sub: "Knows what is left and what is finishing" },
  { icon: "truck", title: "Buying", sub: "Reads supplier bills, even from a photo" },
  { icon: "cash", title: "Accounts", sub: "Keeps cash, bank, expenses and salaries" },
  { icon: "chart", title: "Reports", sub: "Shows profit, makes Excel and PDF files" },
];

/** The name of the product; it is also the way back to dYna. */
function BackName({ className }: { className: string }) {
  return (
    <Link href="/new" aria-label="dYna Business, back to dYna" className={`ui-focus rounded font-serif text-[26px] leading-none text-text ${className}`}>
      d<span className="text-logo">Y</span>na Business
    </Link>
  );
}

/** Each word sits in its own window, so it can rise out of the line. */
function Title({ lines, className }: { lines: readonly string[]; className: string }) {
  return (
    <h1 aria-label={lines.join(" ")} className={`font-serif tracking-[-.025em] ${className}`}>
      {lines.map((line) => (
        <span key={line} aria-hidden="true" className="block">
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

/** Keeps the picture as large as its place allows, standing on the bottom edge. */
function Stage({ layout, className, children }: { layout: IntroLayout; className: string; children?: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = place.current;
    if (!box) return;
    const fit = () => {
      const size = Math.min(box.clientWidth / layout.width, box.clientHeight / layout.keep);
      if (stage.current) {
        stage.current.style.transform = `translate(${(box.clientWidth - layout.width * size) / 2}px, ${box.clientHeight - layout.keep * size}px) scale(${size})`;
      }
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [layout]);
  return (
    <div ref={place} className={className}>
      <div ref={stage} className="absolute left-0 top-0 origin-top-left" style={{ width: layout.width, height: layout.height }}>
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
    <BusinessDialog open={more} title="How it works" onClose={() => setMore(false)}>
      <p className="leading-[1.5] text-text-secondary">
        Write what happened, or send a photo of a bill. The right helper gets it ready. Nothing is saved until you press Allow.
      </p>
      <div className={`${BOX} w-full shrink-0 text-left`}>
        {TEAM.map((one) => (
          <Row key={one.title} left={<IconBox name={one.icon} />} title={one.title} sub={one.sub} />
        ))}
      </div>
      <p className="leading-[1.5] text-text-secondary">Only you and your team can see your shop.</p>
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
            <Title lines={["Meet the team", "behind your shop."]} className="text-[clamp(36px,11.2vw,46px)] leading-[1.04]" />
            <p data-rise className="mt-3 text-[15px] leading-[1.5] text-text-secondary">
              {ABOUT}
            </p>
          </div>
          <Stage layout={PHONE} className="relative mt-3 min-h-0 flex-1" />
          <div data-rise className="relative flex shrink-0 gap-2 px-[18px] pb-[max(20px,env(safe-area-inset-bottom))] pt-3">
            <Link href="/business/setup" className={`${MAIN_BTN} min-w-0 flex-1 !px-2 !text-[14.5px]`}>
              Set up your shop
            </Link>
            <button type="button" onClick={() => setMore(true)} className={`${GHOST_BTN} min-w-0 flex-1 !bg-card !px-2 !text-[14.5px]`}>
              See how it works
            </button>
          </div>
        </main>
        {how}
      </div>
    );
  }

  return (
    <div data-intro="" className="relative h-full w-full overflow-hidden">
      <BackName className="absolute left-11 top-[30px] z-[1]" />
      <main>
        <Stage layout={DESK} className="absolute inset-0">
          <div className="absolute left-[88px] top-[312px] w-[560px]">
            <Title lines={TITLE_LINES} className="text-[88px] leading-none" />
            <p data-rise className="mb-8 mt-[26px] max-w-[492px] text-[19px] leading-[1.55] text-text-secondary">
              {ABOUT}
            </p>
            <div data-rise className="flex gap-2.5">
              <Link href="/business/setup" className={`${MAIN_BTN} !h-[50px] !rounded-xl !px-7 !text-[16px]`}>
                Set up your shop
              </Link>
              <button type="button" onClick={() => setMore(true)} className={`${GHOST_BTN} !h-[50px] !rounded-xl !px-7 !text-[16px]`}>
                See how it works
              </button>
            </div>
          </div>
        </Stage>
      </main>
      {how}
    </div>
  );
}
