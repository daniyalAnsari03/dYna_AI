"use client";

import Lenis from "lenis";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";

type HomeMotionContextValue = {
  reducedMotion: boolean;
  mobile: boolean;
  scrollToSection: (id: string) => void;
  setScrollLocked: (locked: boolean) => void;
};

const HomeMotionContext = createContext<HomeMotionContextValue>({
  reducedMotion: true,
  mobile: true,
  scrollToSection: () => undefined,
  setScrollLocked: () => undefined,
});

export function useHomeMotion() {
  return useContext(HomeMotionContext);
}

export function SmoothScroll({ children }: { children: ReactNode }) {
  const [reducedMotion, setReducedMotion] = useState(true);
  const [mobile, setMobile] = useState(true);
  const [scrollLocked, setScrollLocked] = useState(false);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    const updatePreferences = () => {
      setReducedMotion(motionPreference.matches);
      setMobile(window.innerWidth < 640);
    };

    updatePreferences();
    motionPreference.addEventListener("change", updatePreferences);
    window.addEventListener("resize", updatePreferences);

    return () => {
      motionPreference.removeEventListener("change", updatePreferences);
      window.removeEventListener("resize", updatePreferences);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) return;

    const lenis = new Lenis({
      duration: 1.4,
      easing: (time) => Math.min(1, 1.001 - Math.pow(2, -10 * time)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    let frameId = 0;
    const frame = (time: number) => {
      lenis.raf(time);
      frameId = window.requestAnimationFrame(frame);
    };
    frameId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(frameId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [reducedMotion]);

  // Lenis drives the page scroll on top of the native one, so locking the
  // body alone is not enough while it is running.
  useEffect(() => {
    if (!scrollLocked) return;

    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;

    lenisRef.current?.stop();
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
      lenisRef.current?.start();
    };
  }, [scrollLocked]);

  const scrollToSection = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) return;

    // sections start with their own empty space above the heading
    const space = Number.parseFloat(getComputedStyle(target).paddingTop) || 0;
    const offset = space - (window.innerWidth < 1024 ? 70 : 120);
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(target, { offset });
    } else {
      window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY + offset);
    }
  }, []);

  return (
    <HomeMotionContext.Provider
      value={{ reducedMotion, mobile, scrollToSection, setScrollLocked }}
    >
      {children}
    </HomeMotionContext.Provider>
  );
}

export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const { reducedMotion, mobile } = useHomeMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: mobile ? 16 : 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.6, delay, ease: [0.215, 0.61, 0.355, 1] }}
    >
      {children}
    </motion.div>
  );
}
