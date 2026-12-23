import type { Element, ElementContent, Root, RootContent } from "hast";
import { imageUrls } from "@/lib/imageUrl";

/**
 * In a table of a reply an image address is a "View image" button, never text.
 * Cells with images become <view-image> elements; MarkdownAnswer draws them.
 */
type Parent = Root | Element;

function elements(node: Parent, tag: string): Element[] {
  return (node.children as (RootContent | ElementContent)[]).flatMap((child): Element[] => {
    if (child.type !== "element") return [];
    return child.tagName === tag ? [child] : elements(child, tag);
  });
}

function textOf(node: ElementContent): string {
  if (node.type === "text") return node.value;
  return node.type === "element" ? node.children.map(textOf).join("") : "";
}

/** The images of a cell, when it holds nothing else worth reading. */
function cellImages(cell: Element, column: string): string[] | null {
  const linked = [...elements(cell, "a").map((node) => node.properties.href), ...elements(cell, "img").map((node) => node.properties.src)]
    .filter((value): value is string => typeof value === "string");
  if (linked.length > 0) {
    // text beside the links stays readable
    const plain = cell.children.filter((child) => child.type === "text").map(textOf).join("").replace(/[\s,;|]+/g, "");
    return plain === "" ? imageUrls(linked, column) : null;
  }
  return imageUrls(cell.children.map(textOf).join(""), column);
}

export default function rehypeTableImages() {
  return (tree: Root) => {
    for (const table of elements(tree, "table")) {
      const heads = elements(table, "th").map((cell) => cell.children.map(textOf).join("").trim());
      const rows = elements(table, "tr").map((row) => elements(row, "td")).filter((row) => row.length > 0);
      const found: { cell: Element; name: string; urls: string[]; column: number }[] = [];
      for (const cells of rows) {
        const urls = cells.map((cell, column) => cellImages(cell, heads[column] ?? ""));
        const first = cells.findIndex((cell, column) => urls[column] === null && cell.children.map(textOf).join("").trim() !== "");
        const name = first < 0 ? "" : cells[first].children.map(textOf).join("").trim();
        cells.forEach((cell, column) => {
          const images = urls[column];
          if (images !== null) found.push({ cell, column, urls: images, name: name || heads[column] || "Image" });
        });
      }
      const columns = new Map<number, { url: string; name: string }[]>();
      const buttons: { button: Element; column: number }[] = [];
      for (const { cell, column, urls, name } of found) {
        const images = columns.get(column) ?? [];
        columns.set(column, images);
        const index = images.length;
        images.push(...urls.map((url) => ({ url, name })));
        const button: Element = {
          type: "element",
          tagName: "view-image",
          properties: { index, count: urls.length },
          children: [],
        };
        cell.children = [button];
        buttons.push({ button, column });
      }
      // every button knows all images of its column, so the arrows can go on
      for (const { button, column } of buttons) button.properties.images = JSON.stringify(columns.get(column));
    }
  };
}
