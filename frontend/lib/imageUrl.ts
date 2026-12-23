/**
 * Recognises image addresses in a table cell. The service has the same rule
 * (ts-service/src/connectors/imageUrl.ts) and keeps these cells whatever their length.
 */
const IMAGE_FILE = /\.(?:png|jpe?g|jfif|gif|webp|avif|svg|bmp|apng|ico|heic|tiff?)$/i;
const OTHER_FILE = /\.(?:pdf|html?|docx?|xlsx?|pptx?|csv|txt|json|xml|zip|mp[34]|mov|webm|wav)$/i;
const IMAGE_COLUMN =
  /(?:^|_)(?:image|img|photo|picture|pic|thumbnail|thumb|avatar|logo|banner|icon)s?(?:_|$)/;

/** "imageUrl", "Image URL" and "image_url" all name an image. */
export function isImageColumn(name: string): boolean {
  return IMAGE_COLUMN.test(
    name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toLowerCase(),
  );
}

/** The address when this text is one web image, otherwise null. */
export function imageUrl(text: string, column = ""): string | null {
  const value = text.trim();
  if (!/^https?:\/\/\S+$/i.test(value)) return null;
  let path: string;
  try {
    path = new URL(value).pathname;
  } catch {
    return null;
  }
  if (IMAGE_FILE.test(path)) return value;
  return isImageColumn(column) && !OTHER_FILE.test(path) ? value : null;
}

function entries(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null) return [value];
  if (typeof value !== "string") return [];
  const text = value.trim();
  if (text.startsWith("[") || text.startsWith('{"')) {
    try {
      return entries(JSON.parse(text) as unknown);
    } catch {
      return [];
    }
  }
  // {a,b} is how Postgres writes a list
  const list = text.startsWith("{") && text.endsWith("}") ? text.slice(1, -1).replace(/"/g, "") : text;
  return list.split(/[\s,;|]+(?=https?:\/\/)/i);
}

/** Every image of a cell; null when the cell holds anything else. */
export function imageUrls(value: unknown, column = ""): string[] | null {
  const found: string[] = [];
  for (const entry of entries(value)) {
    const fields = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null;
    const text = fields === null ? entry : (fields.url ?? fields.src);
    const url = typeof text === "string" ? imageUrl(text, column) : null;
    if (url === null) return null;
    found.push(url);
  }
  return found.length === 0 ? null : found;
}
