"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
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

/** Where a part of the chat stands in it, without the movement of an entrance (offsets know no transform). */
export function placeIn(viewport: HTMLElement, part: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = part;
  while (node !== null && node !== viewport && viewport.contains(node)) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  // the viewport itself is no parent for offsets in every browser
  return node === viewport ? top : top - viewport.offsetTop;
}

/**
 * Keeps the chat where the reader needs it. A new question glides to the top
 * and the page then follows the reply in one eased movement (a critically
 * damped spring), never in jumps. It stops as soon as the reader scrolls up.
 * An old chat opens with its last question at the top (`data-last-turn`) and
 * stays there, also while something above or below it is still loading, until
 * the reader moves it. Older turns (`data-turn`) that come in above never move
 * what is being read.
 */
export function useFollowReply(
  scrollRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
  /** changes with every question asked on this page; null for an old chat */
  liveKey: string | null,
) {
  const start = useRef<() => void>(() => {});
  const shift = useRef<(by: number) => void>(() => {});
  const asked = useRef(liveKey);
  useLayoutEffect(() => {
    asked.current = liveKey;
  }, [liveKey]);

  useLayoutEffect(() => {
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
    /** an old chat: its last question was put at the top once */
    let placed = asked.current !== null;
    /** the reader has taken over an old chat */
    let moved = false;

    const liveTurn = () => content.querySelector<HTMLElement>("[data-live-turn]");
    const lastTurn = () => {
      const turns = content.querySelectorAll<HTMLElement>("[data-last-turn]");
      return turns[turns.length - 1] ?? null;
    };
    /** the scroll place at which this question is the first thing on the screen */
    const topOf = (turn: HTMLElement) => {
      const top = placeIn(viewport, turn);
      // the first question of a chat already stands at the top
      if (top - placeIn(viewport, content) < 2) return 0;
      return top - (phone.matches ? PHONE : DESKTOP).question;
    };
    const maxScroll = () => Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const targetOf = (turn: HTMLElement) => {
      const gap = phone.matches ? PHONE : DESKTOP;
      const offset = viewport.scrollTop - viewport.getBoundingClientRect().top;
      const question = topOf(turn);
      const end = visibleEnd(turn) + offset - viewport.clientHeight + gap.end;
      return Math.min(maxScroll(), Math.max(0, question, end));
    };
    const write = (value: number) => {
      viewport.scrollTop = value;
      written = viewport.scrollTop;
    };

    /** An old chat: at its place at once, before the page is painted. */
    const pin = () => {
      const turn = lastTurn();
      if (turn === null || moved) return;
      placed = true;
      viewport.style.overflowAnchor = "none";
      const top = Math.min(maxScroll(), Math.max(0, topOf(turn)));
      if (Math.abs(viewport.scrollTop - top) > 0.5) write(top);
      position = written = viewport.scrollTop;
    };

    const step = (now: number) => {
      frame = 0;
      if (!following) return;
      const turn = liveTurn();
      if (!turn) return;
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
      const live = liveTurn() !== null;
      if (!live || !placed) pin();
      if (live && frame === 0 && following) frame = requestAnimationFrame(step);
    };
    const pause = () => {
      following = false;
      moved = true;
      viewport.style.overflowAnchor = "";
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      velocity = 0;
      lastTime = 0;
    };

    const onWheel = (event: WheelEvent) => {
      if (liveTurn() === null ? event.deltaY !== 0 : event.deltaY < 0 && viewport.scrollTop > 0) pause();
    };
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) pause();
      else if (["ArrowDown", "PageDown", "End", " "].includes(event.key) && liveTurn() === null) pause();
    };
    const onScroll = () => {
      const top = viewport.scrollTop;
      if (Math.abs(top - written) <= 2) return;
      const turn = liveTurn();
      if (!turn) {
        // the bar at the side was pulled; a page that only became shorter is put right by pin
        if (top < maxScroll() - 2 || top > written) pause();
        written = position = top;
        return;
      }
      const target = targetOf(turn);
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
      placed = true;
      moved = false;
      viewport.style.overflowAnchor = "";
      position = viewport.scrollTop;
      written = position;
      velocity = 0;
      lastTime = 0;
      bornAt = performance.now();
      run();
    };

    shift.current = (by) => {
      if (liveTurn() === null && !moved) {
        pin();
        return;
      }
      // some browsers have put the page right by themselves already, others never do
      const now = viewport.scrollTop;
      if (Math.abs(now - written - by) < Math.abs(now - written)) {
        position += now - written;
        written = now;
        return;
      }
      // the browser must not add its own correction to this one, but to what grows after it
      viewport.style.overflowAnchor = "none";
      write(now + by);
      position += by;
      viewport.style.overflowAnchor = "";
    };

    run();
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

  // older turns came in above: what is being read stays where it is
  const first = useRef<{ key: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    const turns = contentRef.current?.querySelectorAll<HTMLElement>("[data-turn]");
    if (!viewport || !turns || turns.length === 0) {
      first.current = null;
      return;
    }
    const before = first.current;
    const key = turns[0].dataset.turn ?? "";
    if (before !== null && before.key !== key) {
      const same = [...turns].find((turn) => turn.dataset.turn === before.key);
      if (same) shift.current(placeIn(viewport, same) - before.top);
    }
    first.current = { key, top: placeIn(viewport, turns[0]) };
  });
}
