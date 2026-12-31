import { useIsPresent, useReducedMotion } from "framer-motion";
import { useEffect, useRef, type RefObject } from "react";

/** The class of a sheet that was pulled to its full height (globals.css). */
const FULL = "m-sheet-full";
const SETTLE_MS = 220;
/** pixels in a millisecond: a finger as quick as this throws the sheet to the next place */
const QUICK = 0.4;
/** pulled down this far, a sheet closes */
const FAR = 160;

/** Where the sheet goes when the finger leaves it at `height`; `speed` is above 0 on the way down. 0: closed. */
export function nextStop(height: number, speed: number, own: number, full: number): number {
  if (height < own) {
    if (speed > QUICK) return 0;
    return speed >= -QUICK && own - height > Math.min(FAR, own * 0.4) ? 0 : own;
  }
  if (Math.abs(speed) > QUICK) return speed > 0 ? own : full;
  return full - height < height - own ? full : own;
}

/** The list under the finger that can scroll up and down, inside this sheet. */
function listAt(target: EventTarget | null, box: HTMLElement): HTMLElement | null {
  for (let at = target instanceof Element ? target : null; at !== null && at !== box; at = at.parentElement) {
    if (!(at instanceof HTMLElement) || at.scrollHeight <= at.clientHeight + 1) continue;
    const overflow = getComputedStyle(at).overflowY;
    if (overflow === "auto" || overflow === "scroll") return at;
  }
  return null;
}

/**
 * A sheet from below follows the finger: up to the full height, down to its own
 * height and further down to close it. A list inside scrolls as before; from
 * its beginning the finger pulls the sheet. `move` stands around `box`.
 */
export function useSheetDrag(
  on: boolean,
  move: RefObject<HTMLElement | null>,
  box: RefObject<HTMLElement | null>,
  close: () => boolean,
) {
  const here = useIsPresent();
  const still = useReducedMotion();
  const now = useRef({ close, here, still });
  useEffect(() => {
    now.current = { close, here, still };
  });

  useEffect(() => {
    const sheet = box.current;
    const around = move.current;
    if (!on || sheet === null || around === null) return;
    let from: { x: number; y: number; list: HTMLElement | null } | null = null;
    let drag: { y: number; seen: number; own: number; full: number; read: number } | null = null;
    let seen = 0;
    let last: { y: number; at: number }[] = [];
    let frame = 0;
    let timer = 0;

    const draw = (height: number, own: number, full: number) => {
      seen = Math.max(0, Math.min(height, full));
      sheet.style.maxHeight = "none";
      sheet.style.minHeight = "0";
      sheet.style.height = `${Math.max(seen, own)}px`;
      around.style.transform = seen < own ? `translateY(${own - seen}px)` : "";
    };
    const rest = (full: boolean) => {
      sheet.classList.toggle(FULL, full);
      for (const name of ["height", "max-height", "min-height"]) sheet.style.removeProperty(name);
      around.style.transform = "";
    };
    const settle = (to: number, own: number, full: number) => {
      const start = seen;
      const begun = performance.now();
      const step = (time: number) => {
        const part = now.current.still ? 1 : Math.min(1, Math.max(0, time - begun) / SETTLE_MS);
        draw(start + (to - start) * (1 - (1 - part) ** 3), own, full);
        if (part < 1) frame = requestAnimationFrame(step);
        else rest(to > own);
      };
      frame = requestAnimationFrame(step);
    };

    const onStart = (event: TouchEvent) => {
      from = null;
      if (event.touches.length !== 1 || drag !== null || !now.current.here) return;
      if (event.target instanceof Element && event.target.closest("input[type=range],iframe") !== null) return;
      const { clientX: x, clientY: y } = event.touches[0];
      from = { x, y, list: listAt(event.target, sheet) };
    };
    const onMove = (event: TouchEvent) => {
      if (from === null) return;
      const { clientX: x, clientY: y } = event.touches[0];
      if (drag === null) {
        const down = y - from.y;
        const aside = Math.abs(x - from.x);
        if (Math.abs(down) < 3 && aside < 3) return;
        const list = from.list;
        // sideways, or a list that is not at its beginning: not for the sheet
        if (aside > Math.abs(down) || !event.cancelable || (down > 0 && list !== null && list.scrollTop > 0)) {
          from = null;
          return;
        }
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        const wasFull = sheet.classList.contains(FULL);
        const read = list?.scrollTop ?? 0;
        const height = sheet.offsetHeight;
        rest(false);
        const own = sheet.offsetHeight;
        rest(true);
        const full = Math.max(own, sheet.offsetHeight);
        rest(wasFull);
        if (list !== null) list.scrollTop = read;
        if (down < 0 && height >= full - 1) {
          from = null;
          return;
        }
        sheet.classList.remove(FULL);
        drag = { y, seen: height, own, full, read };
        last = [];
      }
      event.preventDefault();
      const height = drag.seen + drag.y - y;
      draw(height, drag.own, drag.full);
      // what is left of the way up scrolls the list
      if (height > drag.full && from.list !== null) from.list.scrollTop = drag.read + height - drag.full;
      last = [...last.slice(-4), { y, at: event.timeStamp }];
    };
    const onEnd = (event: TouchEvent) => {
      from = null;
      if (drag === null) return;
      const { own, full } = drag;
      drag = null;
      const first = last[0];
      const end = last.at(-1);
      const fresh = first !== undefined && end !== undefined && end.at > first.at && event.timeStamp - end.at < 80;
      const speed = fresh ? (end.y - first.y) / (end.at - first.at) : 0;
      const to = nextStop(seen, speed, own, full);
      if (to > 0 || event.type === "touchcancel" || !now.current.close()) {
        settle(to === 0 ? own : to, own, full);
        return;
      }
      // it goes on down from here; a sheet that stays open comes back
      timer = window.setTimeout(() => {
        if (now.current.here) settle(own, own, full);
      }, 500);
    };

    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd);
    sheet.addEventListener("touchcancel", onEnd);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onEnd);
    };
  }, [on, move, box]);
}
