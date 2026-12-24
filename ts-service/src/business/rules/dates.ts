/** Days as the person sees them, whatever clock the server has. */

const ZONES: Record<string, string> = {
  PKR: "Asia/Karachi", AED: "Asia/Dubai", SAR: "Asia/Riyadh", INR: "Asia/Kolkata", BDT: "Asia/Dhaka",
  USD: "America/New_York", EUR: "Europe/Berlin", GBP: "Europe/London",
};

function works(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The time zone of the page, or the one that belongs to the currency. */
export function zoneOf(asked: string | undefined, currency: string): string {
  // names only: "+05:00" works in Node but not in every database
  if (asked !== undefined && /^[A-Za-z]+(?:[/_+-][A-Za-z0-9]+)*$/.test(asked) && works(asked)) return asked;
  return ZONES[currency] ?? "UTC";
}

/** YYYY-MM-DD */
export const dayIn = (zone: string, at: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** "Thursday, 24 December 2026" */
export const longDay = (zone: string, at: Date): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(at);

/** "24 Dec 2026, 14:05" */
export const moment = (zone: string, at: Date): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

/** "24 Dec 2026" from "2026-12-24" */
export const shortDay = (day: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));

/** "December 2026" from "2026-12" */
export const monthName = (month: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-01T00:00:00Z`));

export const isMonth = (text: string): boolean => /^\d{4}-\d{2}$/.test(text) && isDay(`${text}-01`);

/** First and last day of "2026-12" */
export const monthDays = (month: string): { from: string; to: string } => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return { from: `${month}-01`, to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10) };
};

export function isDay(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
