import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * Asks for the older part of a chat a screen before the reader is at its top,
 * so it is there when he comes to it. The returned ref goes on an element that
 * stands where the older part comes in; `size` changes with every part.
 */
export function useNearTop(
  scrollRef: RefObject<HTMLElement | null>,
  more: boolean,
  size: number,
  load: () => void,
): (node: HTMLElement | null) => void {
  const mark = useRef<HTMLElement | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  }, [load]);
  useEffect(() => {
    if (!more || mark.current === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        latest.current();
      },
      { root: scrollRef.current, rootMargin: "800px 0px 0px 0px" },
    );
    observer.observe(mark.current);
    return () => observer.disconnect();
  }, [scrollRef, more, size]);
  return useCallback((node) => {
    mark.current = node;
  }, []);
}
