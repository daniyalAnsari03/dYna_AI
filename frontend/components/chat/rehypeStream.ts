import type { Element, ElementContent, Root, RootContent, Text } from "hast";

/**
 * Splits a formatted answer into pieces of one to three words, each with its
 * own start time, so every reply (lists, bold text and tables too) is written
 * softly from top to bottom. The animation itself is in globals.css.
 * Timing is the approved film (docs/ui-final/motion/stream.js).
 */
const WORD_SECONDS = 0.115 * 0.62;
const PARAGRAPH_PAUSE = 0.22;
const ROW_PAUSE = 0.16;

export const PIECE_FADE_SECONDS = 0.85;

/** An answer this short keeps the pace of the film. */
export const UNHURRIED_SECONDS = 4;
/** With the fade of the last words, no answer takes longer than 8 seconds. */
export const LONGEST_SECONDS = 8 - PIECE_FADE_SECONDS;

/** Longer answers are written faster, evenly from the first word to the last. */
export function writingSeconds(natural: number): number {
  if (natural <= UNHURRIED_SECONDS) return natural;
  const room = LONGEST_SECONDS - UNHURRIED_SECONDS;
  return UNHURRIED_SECONDS + room * (1 - Math.exp((UNHURRIED_SECONDS - natural) / room));
}

type Clock = { time: number; seed: number; marks: { node: Element; seconds: number }[] };

function addClass(node: Element, name: string, clock: Clock): void {
  const current = node.properties.className;
  node.properties.className = [...(Array.isArray(current) ? current : []), name];
  clock.marks.push({ node, seconds: clock.time });
}

function pieces(text: string, clock: Clock): ElementContent[] {
  const words = text.match(/\S+\s*|\s+/g) ?? [];
  const result: ElementContent[] = [];
  for (let index = 0; index < words.length; ) {
    clock.seed = (clock.seed * 31 + 11) % 97;
    const size = 1 + (clock.seed % 3);
    const count = Math.min(size, words.length - index);
    const piece: Element = {
      type: "element",
      tagName: "span",
      properties: {},
      children: [{ type: "text", value: words.slice(index, index + size).join("") }],
    };
    addClass(piece, "chat-piece", clock);
    result.push(piece);
    clock.time += WORD_SECONDS * (1 + (clock.seed % 5) * 0.12) * count;
    index += size;
  }
  return result;
}

function wordCount(node: Element | Text): number {
  if (node.type === "text") return node.value.split(/\s+/).filter(Boolean).length;
  return node.children.reduce(
    (sum, child) =>
      child.type === "element" || child.type === "text" ? sum + wordCount(child) : sum,
    0,
  );
}

/** Shown as one block: code and other content that must not be cut. */
function whole(node: Element, clock: Clock): void {
  addClass(node, "chat-block", clock);
  clock.time += Math.min(2, WORD_SECONDS + wordCount(node) * WORD_SECONDS);
}

function table(node: Element, clock: Clock): void {
  const rows: Element[] = [];
  const collect = (element: Element) => {
    for (const child of element.children) {
      if (child.type !== "element") continue;
      if (child.tagName === "tr") rows.push(child);
      else collect(child);
    }
  };
  collect(node);
  for (const row of rows) {
    addClass(row, "chat-block", clock);
    clock.time += ROW_PAUSE;
  }
  clock.time += PARAGRAPH_PAUSE;
}

const PAUSED = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "hr"]);
const WHOLE = new Set(["pre", "code", "hr", "img", "input"]);

function visit<T extends RootContent | ElementContent>(children: T[], clock: Clock): T[] {
  return children.flatMap((child): T[] => {
    if (child.type === "text") {
      return child.value.trim() === "" ? [child] : (pieces(child.value, clock) as T[]);
    }
    if (child.type !== "element") return [child];
    if (child.tagName === "table") {
      table(child, clock);
      return [child];
    }
    if (WHOLE.has(child.tagName)) {
      whole(child, clock);
    } else {
      // the dot or number of a list row must not wait there alone
      if (child.tagName === "li" || child.tagName === "blockquote") {
        addClass(child, "chat-block", clock);
      }
      child.children = visit(child.children, clock);
    }
    if (PAUSED.has(child.tagName)) clock.time += PARAGRAPH_PAUSE;
    return [child];
  });
}

export default function rehypeStream() {
  return (tree: Root) => {
    const clock: Clock = { time: 0, seed: 7, marks: [] };
    tree.children = visit(tree.children, clock);
    const natural = clock.marks[clock.marks.length - 1]?.seconds ?? 0;
    const pace = natural > 0 ? writingSeconds(natural) / natural : 1;
    for (const { node, seconds } of clock.marks) {
      node.properties.style = `animation-delay:${(seconds * pace).toFixed(2)}s`;
    }
  };
}
