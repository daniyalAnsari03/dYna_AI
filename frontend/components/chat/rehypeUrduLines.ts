import type { Element, ElementContent, Root, RootContent } from "hast";

const LINES = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "th", "td"]);
const NESTED = new Set(["ul", "ol", "table", "pre"]);

/** More Urdu letters than Latin ones: "PDF تیار ہے" is Urdu, "Report (رپورٹ) is ready" is not. */
export const mostlyUrdu = (text: string) =>
  (text.match(/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/g)?.length ?? 0) > (text.match(/[a-z]/gi)?.length ?? 0);

/** The words of one line, without the lists, tables and code below it. */
function ownText(node: ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element" || NESTED.has(node.tagName)) return "";
  return node.children.map(ownText).join("");
}

function mark(nodes: (RootContent | ElementContent)[], inLine: boolean, belowUrdu = false): void {
  for (const node of nodes) {
    if (node.type !== "element") continue;
    const line = !inLine && LINES.has(node.tagName);
    let urdu = belowUrdu;
    if (line && mostlyUrdu((node as Element).children.map(ownText).join(""))) {
      urdu = true;
      node.properties = { ...node.properties, dir: "rtl" };
    } else if (line && belowUrdu) {
      urdu = false;
      node.properties = { ...node.properties, dir: "ltr" }; // an English point below an Urdu one
    }
    // a paragraph inside a list point follows its point
    mark(node.children, node.tagName === "li" || (inLine && !NESTED.has(node.tagName)), urdu);
  }
}

/** Urdu lines of a reply read from the right; all other lines stay as they are. */
export default function rehypeUrduLines() {
  return (tree: Root) => mark(tree.children, false);
}
