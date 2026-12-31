import type { Element, Root } from "hast";

const LIST = /^\s*(?:[-*+]|\d{1,3}[.)])\s/;
const INDENTED = /^\s/;
/** a line that is one bold text and no sentence: "**Dhyan dein**" */
const HEADING = /^\*\*[^*]+\*\*:?\s*$/;

/**
 * The model often leaves out the empty line after a list. Markdown would then
 * pull the closing line into the last bullet, so the empty line is added.
 */
export function apart(text: string): string {
  const lines = text.split("\n");
  if (text.includes("```")) return text;
  return lines.flatMap((line, index) => {
    const before = lines[index - 1] ?? "";
    if (line.trim() === "" || before.trim() === "" || INDENTED.test(line) || LIST.test(line) || line.startsWith("|")) return [line];
    return LIST.test(before) || line.startsWith("**") || HEADING.test(before) ? ["", line] : [line];
  }).join("\n");
}

/** A short paragraph that is only bold, with more below it, is a small heading. */
export default function rehypeBoldHeadings() {
  return (tree: Root) => {
    const blocks = tree.children.filter((node): node is Element => node.type === "element");
    for (const node of blocks.slice(0, -1)) {
      const parts = node.children.filter((child) => child.type !== "text" || child.value.trim() !== "");
      const [only] = parts;
      if (node.tagName !== "p" || parts.length !== 1 || only?.type !== "element" || only.tagName !== "strong") continue;
      const words = only.children.map((child) => (child.type === "text" ? child.value : "")).join("");
      if (words.length <= 60 && !/[.!?۔؟]\s*$/.test(words)) node.properties = { ...node.properties, dataHeading: "" };
    }
  };
}
