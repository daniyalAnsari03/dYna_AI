"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { useHomeMotion } from "@/components/home/HomeMotion";
import { LogoText } from "@/components/ui/Logo";

export const SECTIONS = [
  { id: "what-to-ask", label: "What to ask" },
  { id: "your-control", label: "Your control" },
  { id: "questions", label: "Questions" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export function Logo() {
  return (
    <Link href="/" aria-label="dYna home" className="inline-flex">
      <LogoText className="leading-none" />
    </Link>
  );
}

/** The section being read: the last one whose top has passed the upper part of the screen. */
function useCurrentSection(): SectionId | null {
  const [current, setCurrent] = useState<SectionId | null>(null);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = window.innerHeight * 0.35;
      let found: SectionId | null = null;
      for (const { id } of SECTIONS) {
        const section = document.getElementById(id);
        if (!section) continue;
        // from the heading, not from the empty space above it
        const space = Number.parseFloat(getComputedStyle(section).paddingTop) || 0;
        if (section.getBoundingClientRect().top + space <= line) found = id;
      }
      setCurrent(found);
    };
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return current;
}

export default function HomeNav() {
  const { reducedMotion, scrollToSection } = useHomeMotion();
  const [scrolled, setScrolled] = useState(false);
  const current = useCurrentSection();

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 10);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const link = (id: SectionId, label: string, pill: boolean) => (
    <a
      key={id}
      href={`#${id}`}
      aria-current={pill && current === id ? "true" : undefined}
      onClick={(event) => {
        event.preventDefault();
        scrollToSection(id);
      }}
      className={pill ? "s-pill-item" : "s-nav-link"}
    >
      {pill && current === id && (
        <motion.span
          layoutId="home-pill"
          className="s-pill-on"
          style={{ borderRadius: 99 }}
          transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.215, 0.61, 0.355, 1] }}
        />
      )}
      <span className="relative">{label}</span>
    </a>
  );

  return (
    <>
      <header className={`s-head ${scrolled ? "s-head-solid" : ""}`}>
        <div className="s-w s-nav">
          <span className="justify-self-start">
            <Logo />
          </span>
          <nav aria-label="Main navigation" className="hidden items-center gap-[34px] lg:flex">
            {SECTIONS.map(({ id, label }) => link(id, label, false))}
          </nav>
          <Link href="/new" className="s-btn s-small justify-self-end">
            Try dYna
          </Link>
        </div>
      </header>
      <nav aria-label="Sections" className="s-pill lg:hidden">
        {SECTIONS.map(({ id, label }) => link(id, label, true))}
      </nav>
    </>
  );
}
