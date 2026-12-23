"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAccount } from "@/components/auth/UserRow";
import { MobileBar, RoundButton } from "@/components/shell/MobilePage";
import Icon, { type IconName } from "@/components/ui/icons";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, BusinessDialog, BusinessMark, Chevron, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";

const ABOUT =
  "Your shop or wholesale, run by chatting. Record sales, stock, udhaar and expenses by typing or with a photo of a bill";
const SAFE = "Nothing is saved without your permission.";
const POINTS: readonly { icon: IconName; title: string; sub: string }[] = [
  { icon: "camera", title: "Scan a bill", sub: "Items and totals are read" },
  { icon: "chart", title: "Ask anything", sub: "Profit, udhaar, low stock" },
  { icon: "users", title: "Work as a team", sub: "Each person has a role" },
];

function Name({ size }: { size: number }) {
  return (
    <h1 aria-label="dYna Business" className="font-serif leading-tight" style={{ fontSize: size }}>
      d<span className="text-logo">Y</span>na Business
    </h1>
  );
}

const Points = () => (
  <div className={`${BOX} w-full shrink-0 text-left`}>
    {POINTS.map((point) => (
      <Row key={point.title} left={<IconBox name={point.icon} />} title={point.title} sub={point.sub} />
    ))}
  </div>
);

/** The first page of dYna Business, for a person without a business. */
export default function Intro() {
  const router = useRouter();
  const phone = useIsPhone();
  const { email } = useAccount();
  const [more, setMore] = useState(false);

  if (phone) {
    return (
      <div className="m-panel m-page absolute inset-0 overflow-hidden text-[15px]">
        <MobileBar>
          <RoundButton icon="back" label="Back to dYna" onClick={() => router.push("/new")} />
        </MobileBar>
        <main className="m-sheet flex flex-col">
          <div className="chat-scrollbar flex min-h-0 flex-1 flex-col items-center gap-3.5 overflow-y-auto px-[18px] pb-6 pt-14 text-center">
            <span className="grid size-[76px] shrink-0 place-items-center rounded-[22px] border border-card-line bg-card">
              <BusinessMark size={50} />
            </span>
            <Name size={32} />
            <p className="mb-2 text-[15.5px] leading-[1.6] text-text-secondary">
              {ABOUT}. {SAFE}
            </p>
            <Points />
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 px-[18px] pb-[max(24px,env(safe-area-inset-bottom))] text-center">
            {email !== "" && <p className="truncate text-[12.5px] text-text-secondary">Logged in as {email}</p>}
            <Link href="/business/setup" className={`${MAIN_BTN} w-full`}>
              Set up workspace
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="chat-scrollbar flex h-full w-full flex-col overflow-y-auto">
      <header className="shrink-0 px-7 py-[18px]">
        <Link
          href="/new"
          className="ui-focus flex w-fit items-center gap-2.5 rounded text-text-secondary transition-colors hover:text-text"
        >
          <Icon name="chevronLeft" size={18} strokeWidth={1.5} /> Back to dYna
        </Link>
      </header>
      <main className="mx-auto grid w-full max-w-[1080px] flex-1 grid-cols-2 items-center gap-14 px-8 pb-10">
        <div>
          <div className="mb-[22px] flex items-center gap-4">
            <span className="grid size-[58px] shrink-0 place-items-center rounded-[14px] border border-card-line bg-card">
              <BusinessMark size={38} />
            </span>
            <Name size={44} />
          </div>
          <p className="max-w-[470px] text-[17px] leading-[1.6] text-text-secondary">
            {ABOUT}, and ask anything about them. {SAFE}
          </p>
          {email !== "" && <p className="mb-1 mt-7 text-[15px]">Logged in as {email}</p>}
          <p className="mb-[22px] mt-1 text-text-secondary">Setting up takes about 2 minutes.</p>
          <div className="flex gap-2.5">
            <Link href="/business/setup" className={`${MAIN_BTN} !h-11 !px-[26px]`}>
              Set up workspace
            </Link>
            <button type="button" onClick={() => setMore(true)} className={`${GHOST_BTN} !h-11`}>
              Learn more
            </button>
          </div>
        </div>
        <Sample />
      </main>
      <BusinessDialog open={more} title="What dYna Business does" onClose={() => setMore(false)}>
        <Points />
        <p className="leading-[1.5] text-text-secondary">
          {SAFE} Your business data is seen only by you and the people you invite.
        </p>
      </BusinessDialog>
    </div>
  );
}

/** A picture of the phone screen; its figures are an example. */
function Sample() {
  return (
    <div
      aria-hidden="true"
      className="flex h-[560px] w-[330px] flex-col gap-3 justify-self-center overflow-hidden rounded-[44px] border border-input-line px-3.5 py-[18px] shadow-[var(--shadow-modal)]"
      style={{ background: "var(--m-sheet)" }}
    >
      <div className="relative flex items-center justify-between">
        <span className="grid size-10 place-items-center rounded-full bg-m-round">
          <Icon name="menu" size={18} />
        </span>
        <BusinessMark size={36} />
        <span className="w-10" />
        <span className="absolute right-1">
          <Pill>Example</Pill>
        </span>
      </div>
      <p className="self-end rounded-2xl bg-bubble px-[18px] py-[11px]">Show me today</p>
      <div className={`${BOX} px-4 py-3.5 leading-[1.7]`}>
        <p className="text-[12.5px] text-text-secondary">Today</p>
        <p>
          Sales <b className="font-semibold">PKR 48,200</b>
        </p>
        <p>
          Example customer owes <b className="font-semibold">PKR 12,500</b>
        </p>
        <p>Example product is running low.</p>
      </div>
      <div className={BOX}>
        <Row
          left={<IconBox name="chart" />}
          title="December report"
          sub="Ready to open"
          right={<span className="rounded-full bg-ok-bg px-[9px] py-0.5 text-[11.5px] font-medium text-ok">Ready</span>}
        />
      </div>
      <div className={BOX}>
        <Row left={<IconBox name="camera" />} title="Example bill" sub="18 items read" right={<Chevron />} />
      </div>
      <div className="mt-auto flex h-[46px] items-center justify-between rounded-[26px] border border-input-line bg-input pl-[18px] pr-1.5 text-text-secondary">
        Ask your business
        <span className="grid size-8 place-items-center rounded-full bg-btn text-btn-text">
          <Icon name="arrowUp" size={16} strokeWidth={2} />
        </span>
      </div>
    </div>
  );
}
