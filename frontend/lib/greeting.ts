import { useSyncExternalStore } from "react";
import type { MyBusiness } from "./business";
import { t } from "./businessWords";

/** The lines over an empty chat (always English, both chats) and over the Business home page (in its language). */

type Slot = { from: number; lines: readonly [string, string, string] };

/** From this hour on, one line a day in turn. {} is the first name. */
const SLOTS: readonly Slot[] = [
  { from: 0, lines: ["Night owl?", "dYna after dark", "Still up, {}?"] },
  { from: 5, lines: ["Morning, {}", "Early bird", "First light"] },
  { from: 8, lines: ["Morning", "Shutters up", "Big day ahead"] },
  { from: 10, lines: ["dYna time", "In full flow", "What’s first?"] },
  { from: 12, lines: ["Lunch first?", "Halfway there", "Quick bite?"] },
  { from: 14, lines: ["Afternoon, {}", "Second wind", "Keep rolling"] },
  { from: 16, lines: ["Coffee time", "Chai o’clock", "Coffee and dYna?"] },
  { from: 18, lines: ["Evening, {}", "Golden hour", "Rush hour?"] },
  { from: 20, lines: ["Enjoy dYna", "Evening", "One last chai?"] },
  { from: 22, lines: ["Night, {}", "Day well done", "Lights low"] },
];

/** Every Friday from 1 to 7 pm, instead of the line of that time. */
const FRIDAY = { day: 5, from: 13, to: 19, line: "Happy Friday, {}" };

/** The number of this day on the clock of the device. */
const dayOf = (now: Date) => Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);

/** The line of this moment, with {} where the name belongs. */
export function chatLine(now: Date): string {
  if (now.getDay() === FRIDAY.day && now.getHours() >= FRIDAY.from && now.getHours() < FRIDAY.to) return FRIDAY.line;
  const slot = SLOTS.filter(({ from }) => now.getHours() >= from).pop()!;
  return slot.lines[dayOf(now) % 3]!;
}

/** Counts the half hours on the clock of the device. */
export const halfHour = (now: Date) => dayOf(now) * 48 + now.getHours() * 2 + (now.getMinutes() < 30 ? 0 : 1);

/** Without a name the comma before it goes too. */
const tidy = (line: string) => line.replace(/, (?=\??$)/u, "");
export const withName = (line: string, name: string) => tidy(line.replace("{}", () => name));

/** The first name; an email address is not a name. */
export const nameToSay = (name: string) => (name.includes("@") ? "" : (name.trim().split(/\s+/u)[0] ?? ""));

/** In Business the owner is greeted with the name of the shop, everybody else with the name in their invite, as it was typed. */
export const businessName = ({ shop, me }: MyBusiness) => (me.role === "owner" ? shop.name : me.name);

/** The heading of the Business home page: 24 lines, and "Enjoy dYna Business" as every 25th. */
export function homeLine(half: number, name: string): string {
  const lines = [
    t`How’s work going, ${name}?`,
    t("Your shop, at your side"),
    t`Today is yours, ${name}`,
    t("Every sale, counted here"),
    t("Your stock, in sight"),
    t("Let’s get to work"),
    t("Hard work pays off"),
    t`Stay happy, ${name}`,
    t("Every small sale counts"),
    t("Keep your books clean"),
    t("Wishing you a blessed day"),
    t("Greet them with a smile"),
    t("Everything in one place"),
    t("Learn something new today"),
    t("On time orders, happy customers"),
    t("Easy work, good day"),
    t("You’re doing great"),
    t("One step at a time"),
    t("You light up the shop"),
    t("Written means remembered"),
    t`With you again, ${name}`,
    t("Stay patient, keep selling"),
    t("Make it a good one"),
    t`What’s on today, ${name}?`,
    t("Enjoy dYna Business"),
  ];
  return tidy(lines[half % lines.length]!);
}

/** Wakes at every full and half hour, and when a phone that slept shows the page again. */
function onHalfHour(listener: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    const half = 30 * 60_000;
    timer = setTimeout(() => {
      listener();
      wait();
    }, half - (Date.now() % half) + 50);
  };
  wait();
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("focus", listener);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("focus", listener);
  };
}

/** Null on the server: it does not know the clock of the device. */
export const useChatLine = () => useSyncExternalStore(onHalfHour, () => chatLine(new Date()), () => null);
export const useHalfHour = () => useSyncExternalStore(onHalfHour, () => halfHour(new Date()), () => null);
