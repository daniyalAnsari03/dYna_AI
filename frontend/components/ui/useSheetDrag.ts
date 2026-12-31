import { useIsPresent, useReducedMotion } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** How high the finger pulled the sheet; without it the sheet ends at half the screen (.m-sheet-box in globals.css). */
const LIMIT = "--m-limit";
/** Half the screen, measured without the keyboard, so a form does not shrink while somebody types. */
const HALF = "--m-half";
const SETTLE_MS = 220;
/** pixels in a millisecond: a finger as quick as this throws the sheet to the next place */
const QUICK = 0.4;
/** pulled down this far, a sheet closes */
const FAR = 160;

/**
 * Where the sheet goes when the finger leaves it at `height`; `speed` is above 0 on the way down. 0: closed.
 * Above the height it opened with it stays where the finger left it.
 */
export function nextStop(height: number, speed: number, own: number): number {
  if (height >= own) return height;
  if (speed > QUICK) return 0;
  return speed >= -QUICK && own - height > Math.min(FAR, own * 0.4) ? 0 : own;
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
 * A sheet from below opens as high as its content, at most half the screen. Longer
 * content can be pulled up with the finger, as far as it needs, and the sheet stays
 * where the finger leaves it; further down it closes. A list inside scrolls as before;
 * from its beginning the finger pulls the sheet. `move` stands around `box`.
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

  useLayoutEffect(() => {
    const sheet = box.current;
    if (!on || sheet === null) return;
    let width = 0;
    let whole = 0;
    const measure = () => {
      if (window.innerWidth !== width) whole = 0;
      width = window.innerWidth;
      whole = Math.max(whole, window.innerHeight);
      sheet.style.setProperty(HALF, `${Math.round(whole / 2)}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [on, box]);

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
      if (seen > own) sheet.style.setProperty(LIMIT, `${seen}px`);
      else sheet.style.removeProperty(LIMIT);
      around.style.transform = seen < own ? `translateY(${own - seen}px)` : "";
    };
    /** back to the height it opened with */
    const settle = (own: number, full: number) => {
      const start = seen;
      const begun = performance.now();
      const step = (time: number) => {
        const part = now.current.still ? 1 : Math.min(1, Math.max(0, time - begun) / SETTLE_MS);
        draw(start + (own - start) * (1 - (1 - part) ** 3), own, full);
        if (part < 1) frame = requestAnimationFrame(step);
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
        const pulled = sheet.style.getPropertyValue(LIMIT);
        const read = list?.scrollTop ?? 0;
        const height = sheet.offsetHeight;
        sheet.style.removeProperty(LIMIT);
        const own = sheet.offsetHeight;
        sheet.style.setProperty(LIMIT, "100dvh");
        const full = Math.max(own, sheet.offsetHeight);
        if (pulled === "") sheet.style.removeProperty(LIMIT);
        else sheet.style.setProperty(LIMIT, pulled);
        if (list !== null) list.scrollTop = read;
        if (down < 0 && height >= full - 1) {
          from = null;
          return;
        }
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
      const to = nextStop(seen, speed, own);
      if (to > own) return;
      if (to > 0 || event.type === "touchcancel" || !now.current.close()) {
        settle(own, full);
        return;
      }
      // it goes on down from here; a sheet that stays open comes back
      timer = window.setTimeout(() => {
        if (now.current.here) settle(own, full);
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
