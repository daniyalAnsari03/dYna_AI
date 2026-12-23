"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useState } from "react";
import DemoModal from "@/components/home/DemoModal";
import HomeNav, { Logo } from "@/components/home/HomeNav";
import { Reveal, SmoothScroll, useHomeMotion } from "@/components/home/HomeMotion";
import { ApprovalPreview, REORDER, ReorderPreview } from "@/components/home/SitePreviews";
import BrandLogo from "@/components/ui/BrandLogo";
import Icon from "@/components/ui/icons";
import { LogoMark } from "@/components/ui/Logo";
import ThemeSwitch from "@/components/ui/ThemeSwitch";

const START = "/new";

const DATABASES = [
  { provider: "supabase", name: "Supabase" },
  { provider: "neon", name: "Neon" },
  { provider: "postgresql", name: "PostgreSQL" },
  { provider: "railway", name: "Railway" },
  { provider: "render", name: "Render" },
  { provider: "amazon_rds", name: "Amazon RDS" },
] as const;

const ASK = [
  {
    title: "Your store",
    icon: "database",
    questions: [
      "Which products should I reorder?",
      "Who are my top 10 customers?",
      "How much did I sell this month?",
      "Change the Blue Mug price to $18",
    ],
  },
  {
    title: "Your market",
    icon: "search",
    questions: [
      "What do my competitors charge?",
      "Is demand for solar panels growing?",
      "Should I sell in Dubai?",
      "Find three suppliers for mugs",
    ],
  },
  {
    title: "Your writing",
    icon: "mail",
    questions: [
      "Reply to this angry customer",
      "Write a refund policy",
      "Make a report for my partner",
      "Shorten this 20 page file",
    ],
  },
] as const;

const CONTROL = [
  {
    title: "It asks before it changes anything.",
    text: "You see the old value and the new one, then you allow it or not.",
    icon: "shield",
  },
  {
    title: "You choose what it can see.",
    text: "Hide a table, or switch a whole database off.",
    icon: "lockSmall",
  },
  {
    title: "Emails wait for you.",
    text: "dYna writes the draft. It is sent only after you approve.",
    icon: "mail",
  },
] as const;

const QUESTIONS = [
  {
    question: "What do I need to start?",
    answer:
      "An account and one question. Connecting a database is optional, you can add it later.",
  },
  { question: "Do I need to know SQL?", answer: "No. Write the way you talk." },
  {
    question: "Which languages can I write in?",
    answer: "English, Urdu, Roman Urdu and more. dYna answers in the language you use.",
  },
  {
    question: "Can it delete my data by mistake?",
    answer: "It cannot change or delete a row until you press Allow.",
  },
  {
    question: "How do I know the facts are true?",
    answer:
      "Research answers come with links to their sources, so you can open and check them.",
  },
] as const;

/** "#" opens the demo, "#id" scrolls to that section, the rest are pages. */
const FOOTER = [
  {
    title: "Product",
    links: [
      { label: "New task", href: START },
      { label: "Watch demo", href: "#" },
      { label: "How it works", href: "#how-it-works" },
    ],
  },
  {
    title: "Tools",
    links: [
      { label: "Web search", href: "#what-to-ask" },
      { label: "Files", href: "#what-to-ask" },
      { label: "Code", href: "#what-to-ask" },
      { label: "Email", href: "#what-to-ask" },
    ],
  },
  {
    title: "Connectors",
    links: [
      { label: "Supabase", href: "#databases" },
      { label: "Neon", href: "#databases" },
      { label: "PostgreSQL", href: "#databases" },
      { label: "Railway", href: "#databases" },
    ],
  },
] as const;

type DemoTrigger = (trigger: HTMLElement) => void;

function Hero({ onWatchDemo }: { onWatchDemo: DemoTrigger }) {
  return (
    <section className="s-w s-hero">
      <h1>
        Run your business <br className="max-lg:hidden" />
        by asking.
      </h1>
      <p className="s-mu">
        Ask about your sales, your customers or your market. dYna finds the answer, writes what
        you need and gets it done.
      </p>
      <div className="s-hero-actions">
        <Link href={START} className="s-btn">
          Try dYna <Icon name="arrowRight" size={17} />
        </Link>
        <button
          type="button"
          onClick={(event) => onWatchDemo(event.currentTarget)}
          className="s-btn s-out"
        >
          <Icon name="play" size={16} /> Watch demo
        </button>
      </div>
    </section>
  );
}

const STORE_BARS = [
  { name: "Blue Mug", share: 68, sales: "$630" },
  { name: "Desk Lamp", share: 100, sales: "$930" },
  { name: "Notebook Set", share: 44, sales: "$405" },
] as const;

/** Sample chat of the phone homepage. */
function PhonePreview() {
  return (
    <div className="s-w mt-[44px] lg:hidden" aria-hidden="true">
      <div className="s-frame">
        <div className="s-app">
          <div className="s-bubble s-bubble-sm">How is my store doing?</div>
          <p className="mb-3 mt-4 text-[14px]">I am checking your orders, sales and stock.</p>
          <div className="s-card" style={{ borderRadius: 14 }}>
            <div className="s-row s-line-b px-[13px] py-[11px]">
              <span className="s-ic" style={{ width: 32, height: 32 }}>
                <Icon name="database" size={16} />
              </span>
              <div className="leading-[1.35]">
                <div className="text-[13px] font-semibold">Store overview</div>
                <div className="s-mu text-[11px]">My Store</div>
              </div>
            </div>
            <div className="flex">
              {[
                ["Orders", "128"],
                ["Sales", "$4,125"],
                ["Out of stock", "3"],
              ].map(([label, value], index) => (
                <div key={label} className={`flex-1 px-[13px] py-3 ${index ? "s-line-l" : ""}`}>
                  <div className="s-mu text-[11px]">{label}</div>
                  <div className="text-[18px] font-semibold">{value}</div>
                </div>
              ))}
            </div>
            {STORE_BARS.map((row) => (
              <div key={row.name} className="s-row s-line-t h-[42px] px-[13px] text-[13px]">
                <span className="w-[92px] font-medium">{row.name}</span>
                <span className="s-track">
                  <span style={{ width: `${row.share}%` }} />
                </span>
                <span className="w-[42px] text-right font-medium">{row.sales}</span>
              </div>
            ))}
          </div>
          <p className="mt-[14px] text-[14px]">
            <b className="font-semibold">Blue Mug</b> has the most orders, but{" "}
            <b className="font-semibold">Desk Lamp</b> brings in the most sales.
          </p>
        </div>
      </div>
      <div className="s-deep relative mx-[14px] mt-[-66px] rounded-[16px]">
        <ApprovalPreview phone />
      </div>
    </div>
  );
}

/** The app in a frame, with a report and an approval card in front of it. */
function DesktopPreview() {
  return (
    <div className="s-w max-lg:hidden">
      <div className="relative mt-[76px]">
        <div className="s-frame">
          {(["dark", "light"] as const).map((theme) => (
            <Image
              key={theme}
              src={`/home/app-${theme}.webp`}
              alt="A dYna chat that answers a question about a store"
              width={2560}
              height={1440}
              unoptimized
              className={`s-shot s-only-${theme}`}
            />
          ))}
        </div>
        <div className="s-float s-float-left s-card s-row" aria-hidden="true">
          <span className="s-ic">
            <Icon name="file" size={17} />
          </span>
          <div className="flex-1 leading-[1.35]">
            <div className="text-[14px] font-semibold">Solar market report</div>
            <div className="s-mu mt-[3px] text-[12px]">Fact checked, 3 sources</div>
          </div>
          <Icon name="check" size={18} className="text-ok" />
        </div>
        <div className="s-float s-float-right" aria-hidden="true">
          <ApprovalPreview />
        </div>
      </div>
    </div>
  );
}

function DatabaseList({ hidden = false }: { hidden?: boolean }) {
  return (
    <ul className="s-dbs" aria-hidden={hidden || undefined}>
      {DATABASES.map(({ provider, name }) => (
        <li key={provider}>
          <BrandLogo provider={provider} size={28} />
          {name}
        </li>
      ))}
    </ul>
  );
}

function Databases() {
  return (
    <section id="databases" className="s-mu s-databases">
      Works with the database you already have
      <div className="s-marquee">
        <div>
          <DatabaseList />
          <DatabaseList hidden />
        </div>
      </div>
    </section>
  );
}

function WhatToAsk() {
  return (
    <section id="what-to-ask" className="s-w">
      <Reveal>
        <div className="s-ask-head">
          <h2>What would you ask?</h2>
          <p className="s-mu">Real work, in your own words.</p>
        </div>
      </Reveal>
      <div className="s-ask-grid">
        {ASK.map(({ title, icon, questions }, index) => (
          <Reveal key={title} delay={index * 0.08}>
            <div className="s-panel s-ask">
              <div className="s-ask-title">
                <span className="s-ic">
                  <Icon name={icon} />
                </span>
                <h3>{title}</h3>
              </div>
              {questions.map((question) => (
                <Link key={question} href={START} className="s-row s-line-t s-ask-row">
                  <span className="flex-1">{question}</span>
                  <Icon name="arrowRight" size={15} className="s-mu" />
                </Link>
              ))}
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Decision() {
  return (
    <section id="how-it-works" className="s-w">
      <Reveal>
        <div className="s-panel s-decision">
          <div className="s-glow s-glow-decision" />
          <div className="s-decision-text">
            <h2>You ask a question. You get a decision.</h2>
            <p className="s-mu">
              Not a wall of numbers. dYna reads your orders and stock, compares them, and tells
              you what to do next.
            </p>
          </div>
          <div className="s-decision-chat">
            <div className="s-bubble s-bubble-line">Which products should I reorder?</div>
            <p>Reorder these three first. They sell the most and will run out soonest.</p>
            <div className="max-lg:hidden">
              <ReorderPreview sold />
            </div>
            <div className="s-card s-deep lg:hidden" style={{ borderRadius: 14 }}>
              <div className="s-row s-mu s-strip px-[14px] py-2 text-[12px]">
                <span className="flex-1">Product</span>Runs out in
              </div>
              {REORDER.map((row) => (
                <div key={row.name} className="s-row s-line-t h-[58px] px-[14px]">
                  <div className="flex-1 leading-[1.4]">
                    <div className="text-[14px] font-medium">{row.name}</div>
                    <div className="s-mu text-[12px]">
                      {row.stock} in stock, {row.sold} sold per week
                    </div>
                  </div>
                  <b className="text-[14px] font-semibold">{row.left}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function YourControl() {
  return (
    <section id="your-control" className="s-w">
      <Reveal>
        <h2 className="s-control-title">You are still the boss.</h2>
        <div className="s-control">
          {CONTROL.map(({ title, text, icon }) => (
            <div key={title}>
              <Icon name={icon} size={24} />
              <div>
                <h3>{title}</h3>
                <p className="s-mu">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </Reveal>
    </section>
  );
}

function Questions({ onWatchDemo }: { onWatchDemo: DemoTrigger }) {
  const [open, setOpen] = useState<number | null>(3);
  return (
    <section id="questions" className="s-w s-questions">
      <div className="s-questions-text">
        <div className="s-mu s-eyebrow">Questions</div>
        <h2>Before you start</h2>
        <p className="s-mu">Short answers about your data, your language and your control.</p>
        <button
          type="button"
          onClick={(event) => onWatchDemo(event.currentTarget)}
          className="s-link"
        >
          Watch demo <Icon name="arrowRight" />
        </button>
      </div>
      <div className="s-faq">
        {QUESTIONS.map(({ question, answer }, index) => {
          const shown = open === index;
          return (
            <div key={question} data-open={shown || undefined}>
              <h3>
                <button
                  type="button"
                  id={`question-${index}`}
                  aria-expanded={shown}
                  aria-controls={`answer-${index}`}
                  onClick={() => setOpen(shown ? null : index)}
                >
                  <span className="flex-1">{question}</span>
                  <Icon name="chevronDown" size={19} className="s-mu" />
                </button>
              </h3>
              <div
                id={`answer-${index}`}
                role="region"
                aria-labelledby={`question-${index}`}
                inert={!shown}
                className="s-answer"
              >
                <div>
                  <p className="s-mu">{answer}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AskFirst() {
  return (
    <section className="s-w">
      <Reveal>
        <div className="s-panel s-first">
          <div className="s-glow s-glow-first" />
          <div className="relative">
            <LogoMark className="s-first-mark" />
            <h2>What do you want to know first?</h2>
            <Link href={START} aria-label="Ask dYna" className="s-row s-first-input">
              <span className="s-mu flex-1 text-left">Ask dYna</span>
              <span className="s-first-send">
                <Icon name="arrowUp" size={18} />
              </span>
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Footer({ onWatchDemo }: { onWatchDemo: DemoTrigger }) {
  const { scrollToSection } = useHomeMotion();
  return (
    <footer className="s-foot">
      <div className="s-w s-foot-top">
        <div className="lg:flex-1">
          <Logo />
          <p className="s-mu">Ask about your business. Get it done.</p>
        </div>
        <div className="s-foot-cols">
          {FOOTER.map((column) => (
            <div key={column.title}>
              <div className="font-medium">{column.title}</div>
              {column.links.map(({ label, href }) =>
                href === "#" ? (
                  <button
                    key={label}
                    type="button"
                    onClick={(event) => onWatchDemo(event.currentTarget)}
                  >
                    {label}
                  </button>
                ) : href.startsWith("#") ? (
                  <a
                    key={label}
                    href={href}
                    onClick={(event) => {
                      event.preventDefault();
                      scrollToSection(href.slice(1));
                    }}
                  >
                    {label}
                  </a>
                ) : (
                  <Link key={label} href={href}>
                    {label}
                  </Link>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="s-w s-row s-mu s-foot-end">
        © 2026 dYna. All rights reserved.
        <ThemeSwitch option={38} />
      </div>
    </footer>
  );
}

export default function HomePage() {
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoTrigger, setDemoTrigger] = useState<HTMLElement | null>(null);

  const openDemo = useCallback<DemoTrigger>((trigger) => {
    setDemoTrigger(trigger);
    setDemoOpen(true);
  }, []);

  const closeDemo = useCallback(() => setDemoOpen(false), []);

  return (
    <SmoothScroll>
      <div className="site home-page">
        <div className="s-light" aria-hidden="true">
          <div />
        </div>
        <HomeNav />
        <main className="relative">
          <Hero onWatchDemo={openDemo} />
          <DesktopPreview />
          <PhonePreview />
          <Databases />
          <WhatToAsk />
          <Decision />
          <YourControl />
          <Questions onWatchDemo={openDemo} />
          <AskFirst />
        </main>
        <Footer onWatchDemo={openDemo} />
        <DemoModal open={demoOpen} onClose={closeDemo} trigger={demoTrigger} />
      </div>
    </SmoothScroll>
  );
}
