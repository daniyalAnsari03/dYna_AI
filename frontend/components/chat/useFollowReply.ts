"use client";

import { useEffect, useRef, type RefObject } from "react";
import { PHONE_QUERY } from "@/lib/useIsPhone";
import { LONGEST_SECONDS, UNHURRIED_SECONDS } from "./rehypeStream";

// Phones: the input and the icon row stand over the last 164px of the chat.
const DESKTOP = { question: 10, end: 28 };
const PHONE = { question: 14, end: 164 };

const clocks = new WeakMap<
  HTMLElement,
  { start: number; ahead: number; parts: { node: HTMLElement; delay: number }[]; index: number }
>();

/** Bottom of what is really visible: words not written yet do not count. */
function visibleEnd(turn: HTMLElement): number {
  const streams = turn.querySelectorAll<HTMLElement>("[data-streaming]");
  const stream = streams[streams.length - 1];
  if (!stream) {
    return (turn.querySelector("[data-turn-end]") ?? turn).getBoundingClientRect().top;
  }
  let state = clocks.get(stream);
  if (!state) {
    const parts = [...stream.querySelectorAll<HTMLElement>(".chat-piece, .chat-block")]
      .map((node) => ({ node, delay: parseFloat(node.style.animationDelay) || 0 }))
      .sort((left, right) => left.delay - right.delay);
    // the eased page runs a third of a second behind; with a long, faster
    // written answer it aims that much ahead, so the new words stay in view
    const last = parts[parts.length - 1]?.delay ?? 0;
    const hurry = (last - UNHURRIED_SECONDS) / (LONGEST_SECONDS - UNHURRIED_SECONDS);
    const ahead = Math.min(1, Math.max(0, hurry)) / 3;
    state = { start: performance.now(), ahead, parts, index: 0 };
    clocks.set(stream, state);
  }
  const time = (performance.now() - state.start) / 1000 + state.ahead;
  while (state.index < state.parts.length - 1 && state.parts[state.index + 1].delay <= time) {
    state.index += 1;
  }
  const part = state.parts[state.index]?.node;
  if (!part) return stream.getBoundingClientRect().top;
  // a list row is taller than the words it shows so far
  const first = part.classList.contains("chat-block") ? part.querySelector(".chat-piece") : null;
  return (first ?? part).getBoundingClientRect().bottom + 4;
}

/**
 * Keeps the chat where the reader needs it. A new question glides to the top
 * and the page then follows the reply in one eased movement (a critically
 * damped spring), never in jumps. It stops as soon as the reader scrolls up.
 * An old chat simply opens at its end.
 */
export function useFollowReply(
  scrollRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
  /** changes with every question asked on this page; null for an old chat */
  liveKey: string | null,
) {
  const start = useRef<() => void>(() => {});

  useEffect(() => {
    const viewport = scrollRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const phone = window.matchMedia(PHONE_QUERY);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let following = true;
    let frame = 0;
    let position = viewport.scrollTop;
    let written = position;
    let velocity = 0;
    let lastTime = 0;
    let bornAt = 0;

    const liveTurn = () => content.querySelector<HTMLElement>("[data-live-turn]");
    const maxScroll = () => Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const targetOf = (turn: HTMLElement) => {
      const gap = phone.matches ? PHONE : DESKTOP;
      const offset = viewport.scrollTop - viewport.getBoundingClientRect().top;
      const question = turn.getBoundingClientRect().top + offset - gap.question;
      const end = visibleEnd(turn) + offset - viewport.clientHeight + gap.end;
      return Math.min(maxScroll(), Math.max(0, question, end));
    };
    const write = (value: number) => {
      viewport.scrollTop = value;
      written = viewport.scrollTop;
    };

    const step = (now: number) => {
      frame = 0;
      if (!following) return;
      const turn = liveTurn();
      if (!turn) {
        write(maxScroll());
        position = written;
        return;
      }
      // the page only ever moves down by itself
      const target = Math.max(targetOf(turn), written);
      if (reduced.matches) {
        write(target);
        position = written;
        return;
      }
      const seconds = lastTime === 0 ? 0 : Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const pull = now - bornAt < 1200 ? 7.5 : 6;
      for (let index = 0; index < 4; index += 1) {
        const slice = seconds / 4;
        velocity += (pull * pull * (target - position) - 2 * pull * velocity) * slice;
        position += velocity * slice;
      }
      write(position);
      const resting = Math.abs(target - position) < 0.4 && Math.abs(velocity) < 2;
      if (resting && turn.querySelector("[data-streaming]") === null) {
        velocity = 0;
        lastTime = 0;
        return;
      }
      frame = requestAnimationFrame(step);
    };
    const run = () => {
      if (frame === 0 && following) frame = requestAnimationFrame(step);
    };
    const pause = () => {
      following = false;
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      velocity = 0;
      lastTime = 0;
    };

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0 && viewport.scrollTop > 0) pause();
    };
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) pause();
    };
    const onScroll = () => {
      const top = viewport.scrollTop;
      if (Math.abs(top - written) <= 2) return;
      const turn = liveTurn();
      const target = turn ? targetOf(turn) : maxScroll();
      const back = top < written;
      written = top;
      position = top;
      velocity = 0;
      if (back) {
        // the reader goes up, also by a few pixels under a slow finger; a page
        // that only became shorter stays at its end and keeps following
        if (top < maxScroll() - 2) pause();
      } else if (top >= target - 24) {
        // the reader is at the newest words again
        following = true;
        run();
      }
    };

    start.current = () => {
      following = true;
      position = viewport.scrollTop;
      written = position;
      velocity = 0;
      lastTime = 0;
      bornAt = performance.now();
      run();
    };

    const observer = new ResizeObserver(run);
    observer.observe(content);
    observer.observe(viewport);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    viewport.addEventListener("wheel", onWheel, { passive: true });
    viewport.addEventListener("touchmove", pause, { passive: true });
    viewport.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", onScroll);
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("touchmove", pause);
      viewport.removeEventListener("keydown", onKey);
    };
  }, [scrollRef, contentRef]);

  useEffect(() => {
    if (liveKey !== null) start.current();
  }, [liveKey]);
}
