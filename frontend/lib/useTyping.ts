import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from "react";

/** Less than this is the address bar of the browser, more is the keyboard. */
const KEYBOARD = 120;
/** A device without a keyboard on the screen gets the buttons after this time as well. */
const NO_KEYBOARD_MS = 500;

/**
 * A phone while somebody types in a chat: "+" and the model stand under the input, and the icon row stays down
 * behind the keyboard. `off`: the input cannot be used now. The styles are at `html[data-keyboard]` in globals.css.
 */
export function useTyping(phone: boolean, off = false) {
  const [focused, setFocused] = useState(false);
  const [ready, setReady] = useState(false);
  if (off && focused) setFocused(false);
  const active = phone && focused && !off;
  if (!active && ready) setReady(false);
  /** the height without the keyboard */
  const whole = useRef(0);

  useEffect(() => {
    if (!phone) return;
    const page = document.documentElement;
    const seen = window.visualViewport;
    const target = seen ?? window;
    const height = () => seen?.height ?? window.innerHeight;
    const clear = () => {
      delete page.dataset.keyboard;
      page.style.removeProperty("--m-keyboard");
      page.style.removeProperty("--m-visible");
    };

    if (!active) {
      // the input was left: the icon row comes back only when the keyboard is away, so it never rides on it
      if (page.dataset.keyboard === undefined) return;
      const gone = () => {
        if (whole.current - height() < KEYBOARD) clear();
      };
      gone();
      target.addEventListener("resize", gone);
      const timer = setTimeout(clear, 700);
      return () => {
        clearTimeout(timer);
        target.removeEventListener("resize", gone);
      };
    }

    if (page.dataset.keyboard === undefined) whole.current = height();
    let lowest = Infinity;
    const show = () => {
      page.dataset.keyboard = "";
      setReady(true);
    };
    const fit = () => {
      const now = height();
      // where the keyboard lies over the page instead of making it smaller, the page ends above it
      page.style.setProperty("--m-keyboard", `${Math.max(0, Math.round(window.innerHeight - now))}px`);
      page.style.setProperty("--m-visible", `${Math.round(now)}px`);
      if (seen && seen.offsetTop > 0) window.scrollTo(0, 0);
      if (whole.current - now > KEYBOARD) show();
      lowest = Math.min(lowest, now);
      // the back button of the phone closes the keyboard and leaves the cursor
      if (now - lowest > KEYBOARD && document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
    };
    fit();
    target.addEventListener("resize", fit);
    const timer = setTimeout(show, NO_KEYBOARD_MS);
    return () => {
      clearTimeout(timer);
      target.removeEventListener("resize", fit);
    };
  }, [phone, active]);

  // another page of the app starts without it
  useEffect(() => () => void delete document.documentElement.dataset.keyboard, []);

  return {
    /** the buttons stand under the input */
    typing: active && ready,
    /** for the form around the input */
    watch: {
      onFocus: (event: FocusEvent) => {
        if (event.target instanceof HTMLTextAreaElement) setFocused(true);
      },
      onBlur: (event: FocusEvent) => {
        if (event.target instanceof HTMLTextAreaElement) setFocused(false);
      },
      // a press on a button keeps the cursor in the text, so nothing moves away under the finger
      onMouseDown: (event: MouseEvent) => {
        if (active && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
      },
    },
  };
}
