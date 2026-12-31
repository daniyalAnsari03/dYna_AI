"use client";

import { useEffect, useRef, useState } from "react";
import { breathAt, PETAL, petalsAt, styleTurn } from "@/lib/petals";

/**
 * The mark of dYna Business: three moving petals in the shape of a Y. No light and no shade around it (owner).
 * The shapes are made once; only their attributes change. Still where the device asks for less motion.
 */
export default function PetalMark({ size, motion }: { size: number; motion: number }) {
  const root = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = root.current;
    if (svg === null) return;
    const body = svg.querySelector<SVGGElement>("[data-body]")!;
    const shapes = [...body.querySelectorAll("path")];
    const show = (seconds: number) => {
      petalsAt(motion, seconds).forEach((petal, index) => {
        const shape = shapes[index]!;
        shape.setAttribute("transform", petal.transform);
        shape.setAttribute("fill", petal.colour);
        shape.setAttribute("opacity", String(petal.opacity));
      });
      body.setAttribute("transform", `scale(${breathAt(seconds)})`);
    };
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const start = () => {
      cancelAnimationFrame(frame);
      show(0);
      if (calm.matches) return;
      let first: number | null = null;
      const next = (time: number) => {
        first ??= time;
        show((time - first) / 1000);
        frame = requestAnimationFrame(next);
      };
      frame = requestAnimationFrame(next);
    };
    start();
    calm.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      calm.removeEventListener("change", start);
    };
  }, [motion]);

  return (
    <svg ref={root} width={size} height={size} viewBox="-56 -56 112 112" aria-hidden="true" data-petals={motion} className="block shrink-0 overflow-visible">
      <g data-body="">
        {petalsAt(motion, 0).map((petal, index) => (
          <path key={index} d={PETAL} transform={petal.transform} fill={petal.colour} opacity={petal.opacity} />
        ))}
      </g>
    </svg>
  );
}

const nextThinking = styleTurn("dyna-petals-thinking");

/** Beside the step while Business thinks or works: one style as long as it lasts, another one the next time. */
export function ThinkingPetals() {
  const [motion] = useState(nextThinking);
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
      <PetalMark size={26} motion={motion} />
    </span>
  );
}
