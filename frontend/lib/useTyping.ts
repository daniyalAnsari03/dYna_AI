import { useEffect, useState, type FocusEvent, type MouseEvent } from "react";

/** Less than this is the address bar of the browser, more is the keyboard. */
const KEYBOARD = 120;

/**
 * A phone while somebody types in a chat: the icon row hides and "+" and the model stand under the input.
 * `off`: the input cannot be used now. The styles are at `html[data-typing]` in globals.css.
 */
export function useTyping(phone: boolean, off = false) {
  const [focused, setFocused] = useState(false);
  if (off && focused) setFocused(false);
  const typing = phone && focused && !off;

  useEffect(() => {
    if (!typing) return;
    const page = document.documentElement;
    const seen = window.visualViewport;
    let lowest = Infinity;
    const fit = () => {
      const height = seen?.height ?? window.innerHeight;
      // where the keyboard lies over the page instead of making it smaller, the page ends above it
      page.style.setProperty("--m-keyboard", `${Math.max(0, Math.round(window.innerHeight - height))}px`);
      page.style.setProperty("--m-visible", `${Math.round(height)}px`);
      if (seen && seen.offsetTop > 0) window.scrollTo(0, 0);
      lowest = Math.min(lowest, height);
      // the back button of the phone closes the keyboard and leaves the cursor
      if (height - lowest > KEYBOARD && document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
    };
    page.dataset.typing = "";
    fit();
    const target = seen ?? window;
    target.addEventListener("resize", fit);
    return () => {
      target.removeEventListener("resize", fit);
      delete page.dataset.typing;
      page.style.removeProperty("--m-keyboard");
      page.style.removeProperty("--m-visible");
    };
  }, [typing]);

  return {
    typing,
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
        if (typing && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
      },
    },
  };
}
