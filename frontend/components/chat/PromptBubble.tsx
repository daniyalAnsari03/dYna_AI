"use client";

import { useEffect, useId, useRef, useState } from "react";
import Icon from "@/components/ui/icons";

export default function PromptBubble({ goal }: { goal: string }) {
  const id = useId();
  const text = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const element = text.current;
    if (!element) return;
    // scrollHeight includes hidden lines even when the visible text is clamped.
    const measure = () => {
      if (!element.isConnected) return;
      setLong(expanded || element.scrollHeight > element.clientHeight + 2);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [goal, expanded]);

  return (
    <div className="ml-auto w-fit min-w-0 max-w-[min(80%,640px)] rounded-[16px] bg-bubble px-[18px] py-3 text-[15px] max-lg:max-w-[85%] max-lg:rounded-[22px] max-lg:px-4 max-lg:py-[11px] max-lg:text-[16px]">
      <p
        ref={text}
        id={id}
        className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${expanded ? "" : "line-clamp-3"}`}
      >
        {goal}
      </p>
      {long && (
        <button
          type="button"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="ui-focus mt-1.5 inline-flex items-center gap-1 rounded text-[13px] text-text-secondary transition-colors duration-150 hover:text-text"
        >
          {expanded ? "See less" : "See more"}
          <Icon name="chevronDown" size={14} className={expanded ? "rotate-180" : ""} />
        </button>
      )}
    </div>
  );
}
