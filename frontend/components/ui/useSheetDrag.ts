import { useIsPresent, useReducedMotion } from "framer-motion";
import { useEffect, useRef, type RefObject } from "react";

/** pixels in a millisecond: a finger as quick as this throws the sheet to the next place */
const QUICK = 0.4;
/** pulled down this far below its lower place, a sheet closes */
const FAR = 160;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Bars at the end of a sheet with this mark stay at the end of what is seen. */
const FOOT = "[data-sheet-foot]";

/**
 * The two places a sheet rests at: the middle and the top. A sheet whose content
 * needs less than nearly the whole screen has its own height as the lower one.
 */
export function lowPlace(own: number, half: number, full: number): number {
  const low = own > full * 0.8 ? half : own;
  return low >= full - 60 ? full : low;
}

/** Where the sheet goes when the finger leaves it at `height`; `speed` is above 0 on the way down. 0: closed. */
export function nextStop(height: number, speed: number, low: number, full: number): number {
  if (height < low) {
    if (Math.abs(speed) > QUICK) return speed > 0 ? 0 : low;
    return low - height > Math.min(FAR, low * 0.4) ? 0 : low;
  }
  if (Math.abs(speed) > QUICK) return speed > 0 ? low : full;
  return height - low < full - height ? low : full;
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

type Drag = {
  /** where the finger was when the sheet began to follow, and how much of the sheet was seen then */
  y: number;
  start: number;
  low: number;
  full: number;
  list: HTMLElement | null;
  read: number;
};

/**
 * A sheet from below opens as high as its content, up to the top. The finger moves
 * it, and it rests in the middle or at the top; further down it closes. While it
 * moves it only slides: it has its full height all the time and `move`, which stands
 * around `box`, is shifted, so the phone never has to lay out the content again.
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
    let from: { x: number; y: number; list: HTMLElement | null; turned: boolean } | null = null;
    let drag: Drag | null = null;
    let seen = 0;
    let last: { y: number; at: number }[] = [];
    let running: Animation[] = [];
    let frame = 0;
    let timer = 0;
    // the screen without the keyboard, so the middle stays where it is while somebody types
    let width = window.innerWidth;
    let screen = window.innerHeight;
    let known = sheet.offsetHeight;
    let knownScreen = screen;

    const feet = () => sheet.querySelectorAll<HTMLElement>(FOOT);
    const shiftOf = (height: number, full: number) => `translate3d(0, ${full - height}px, 0)`;
    const footOf = (height: number, low: number, full: number) => `translate3d(0, ${Math.max(low, height) - full}px, 0)`;
    const draw = (height: number, low: number, full: number) => {
      seen = Math.max(0, Math.min(height, full));
      around.style.transform = shiftOf(seen, full);
      for (const bar of feet()) bar.style.transform = footOf(seen, low, full);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      for (const one of running) one.cancel();
      running = [];
    };
    /** The height it rests with, so its list ends where the screen ends. */
    const rest = (height: number, own: boolean) => {
      if (own) sheet.style.removeProperty("height");
      else sheet.style.height = `${height}px`;
      around.style.transform = "";
      for (const bar of feet()) bar.style.transform = "";
      known = sheet.offsetHeight;
    };
    const glide = (to: number, speed: number, { low, full }: Drag) => {
      const start = seen;
      const end = () => {
        running = [];
        rest(to, to === low && isOwn);
      };
      if (now.current.still || Math.abs(to - start) < 1) {
        end();
        return;
      }
      const duration = Math.max(180, Math.min(340, Math.abs(to - start) / Math.max(1.4, Math.abs(speed))));
      draw(to, low, full);
      const timing = { duration, easing: EASE };
      const main = around.animate([{ transform: shiftOf(start, full) }, { transform: shiftOf(to, full) }], timing);
      running = [main];
      for (const bar of feet()) running.push(bar.animate([{ transform: footOf(start, low, full) }, { transform: footOf(to, low, full) }], timing));
      main.onfinish = end;
    };
    /** the lower place is the height of the content, and not the middle of the screen */
    let isOwn = true;

    const begin = (y: number, list: HTMLElement | null) => {
      const shift = new DOMMatrix(getComputedStyle(around).transform).m42;
      const height = sheet.offsetHeight - shift;
      stop();
      const read = list?.scrollTop ?? 0;
      sheet.style.removeProperty("height");
      const own = sheet.offsetHeight;
      const full = Math.round(parseFloat(getComputedStyle(sheet).maxHeight));
      const low = lowPlace(own, Math.round(screen / 2), full);
      isOwn = low === own;
      sheet.style.height = `${full}px`;
      if (list !== null) list.scrollTop = read;
      drag = { y, start: height, low, full, list, read };
      last = [];
      draw(height, low, full);
    };

    const onStart = (event: TouchEvent) => {
      from = null;
      if (event.touches.length !== 1 || drag !== null || !now.current.here) return;
      if (event.target instanceof Element && event.target.closest("input[type=range],iframe") !== null) return;
      const { clientX: x, clientY: y } = event.touches[0];
      cancelAnimationFrame(frame);
      from = { x, y, list: listAt(event.target, sheet), turned: false };
    };
    const onMove = (event: TouchEvent) => {
      if (from === null) return;
      const { clientX: x, clientY: y } = event.touches[0];
      if (drag === null) {
        const down = y - from.y;
        if (!from.turned) {
          const aside = Math.abs(x - from.x);
          if (Math.abs(down) < 3 && aside < 3) return;
          if (aside > Math.abs(down)) {
            from = null;
            return;
          }
          from.turned = true;
        }
        if (down === 0) return;
        const top = Math.round(parseFloat(getComputedStyle(sheet).maxHeight));
        const atTop = running.length === 0 && sheet.offsetHeight >= top - 1;
        // at the top the list scrolls; once it is at its beginning the same finger pulls the sheet down
        if (down < 0 ? atTop || !event.cancelable : from.list !== null && from.list.scrollTop > 0) {
          from.y = y;
          return;
        }
        begin(y, from.list);
      }
      const held = drag as Drag | null;
      if (held === null) return;
      if (event.cancelable) event.preventDefault();
      const height = held.start + held.y - y;
      draw(height, held.low, held.full);
      // what is left of the way up scrolls the list
      if (held.list !== null) {
        if (height > held.full) held.list.scrollTop = held.read + height - held.full;
        else if (held.list.scrollTop !== held.read) held.list.scrollTop = held.read;
      }
      last = [...last.slice(-4), { y, at: event.timeStamp }];
    };
    /** the list goes on a little after a quick finger, as when it scrolls by itself */
    const roll = (list: HTMLElement, speed: number) => {
      let before = performance.now();
      const step = (time: number) => {
        const passed = Math.max(1, time - before);
        before = time;
        list.scrollTop += speed * passed;
        speed *= 0.998 ** passed;
        if (speed > 0.03) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    const onEnd = (event: TouchEvent) => {
      from = null;
      if (drag === null) return;
      const held = drag;
      drag = null;
      const first = last[0];
      const end = last.at(-1);
      const fresh = first !== undefined && end !== undefined && end.at > first.at && event.timeStamp - end.at < 80;
      const speed = fresh ? (end.y - first.y) / (end.at - first.at) : 0;
      if (held.list !== null && seen >= held.full && speed < -0.1 && !now.current.still) roll(held.list, -speed);
      const to = event.type === "touchcancel" ? (seen < held.low ? held.low : nextStop(seen, 0, held.low, held.full)) : nextStop(seen, speed, held.low, held.full);
      if (to > 0) {
        glide(to, speed, held);
        return;
      }
      if (!now.current.close()) {
        glide(held.low, 0, held);
        return;
      }
      // it goes on down from here; a sheet that stays open comes back
      timer = window.setTimeout(() => {
        if (now.current.here) glide(held.low, 0, held);
      }, 500);
    };

    // content that arrives later lifts the sheet softly
    const grown = new ResizeObserver(() => {
      const height = sheet.offsetHeight;
      const more = height - known;
      const same = window.innerHeight === knownScreen;
      known = height;
      knownScreen = window.innerHeight;
      if (!same || more < 24 || drag !== null || running.length > 0 || sheet.style.height !== "" || now.current.still || !now.current.here) return;
      const main = around.animate([{ transform: `translate3d(0, ${more}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 260, easing: EASE });
      running = [main];
      main.onfinish = () => {
        running = [];
      };
    });
    const onResize = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        screen = 0;
        if (drag === null && running.length === 0) sheet.style.removeProperty("height");
      }
      screen = Math.max(screen, window.innerHeight);
    };

    grown.observe(sheet);
    window.addEventListener("resize", onResize);
    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd);
    sheet.addEventListener("touchcancel", onEnd);
    return () => {
      stop();
      grown.disconnect();
      window.removeEventListener("resize", onResize);
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onEnd);
    };
  }, [on, move, box]);
}
