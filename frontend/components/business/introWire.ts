import { t } from "@/lib/businessWords";
/** The moving picture of the first Business page: where things are and when they move. */

type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point];
export type IntroLayout = {
  width: number;
  height: number;
  /** how much of the height must be seen; below it are only clothes */
  keep: number;
  /** the middle of the logo */
  mark: { x: number; y: number; size: number };
  /** salesman, owner, accounts: the place of each person and of the small card above */
  people: readonly { x: number; y: number; size: number; card: Point }[];
  /** under each phone: what this person can see; on a small screen the card above says it */
  sees: readonly Point[] | null;
  /** the card of the AI, beside the logo */
  aiCard: Point;
  cardSize: number;
  /** 1 is the full thickness of the wire */
  wire: number;
  /** ten curves: four to the first phone, two to the second, three to the third, one out */
  /** "dot" is the dot of the logo where the wire comes out */
  route: (sway: (speed: number, start: number) => number, dot: Point) => readonly Curve[];
};

/** seconds: the page opens once, then the story runs again and again */
export const OPEN = 4.6;
export const ROUND = 24;
/** seconds: breathing and swaying */
export const SWAY = 10;
/** a moment where everything is connected, for people who switched motion off */
export const STILL = OPEN + 21.8;
export const said = () => t("Sold 5 pieces");

/** The most room added between the words and the people; a wider screen gets the rest at both sides. */
export const MIDDLE = 160;

/** The computer picture. "extra" is the room added between the words and the people. */
export const desk = (extra: number): IntroLayout => ({
  width: 1440 + extra,
  height: 900,
  keep: 900,
  mark: { x: 113, y: 220, size: 1.1 },
  people: [
    { x: 622 + extra, y: 376, size: 1.15, card: [794 + extra, 334] },
    { x: 900 + extra, y: 262, size: 0.9, card: [1036 + extra, 226] },
    { x: 1096 + extra, y: 398, size: 1.15, card: [1300 + extra, 358] },
  ],
  sees: [[794 + extra, 806], [1036 + extra, 602], [1268 + extra, 828]],
  aiCard: [330 + extra * 0.1, 76],
  cardSize: 1,
  wire: 1,
  route: (sway, dot) => {
    const [x1, y1, x2, y2] = [sway(1, 0) + extra * 0.5, sway(2, 1), sway(2, 2) + extra, sway(1, 3)];
    const [you, stock, cash] = [[794 + extra, 704], [1035 + extra, 519], [1268 + extra, 726]] as const;
    return [
      [dot, [dot[0] + 112 + extra * 0.16, dot[1] - 40], [420 + x1 - extra * 0.16, 270 + y1], [538 + x1, 232 + y1]],
      [[538 + x1, 232 + y1], [640 + x1, 199 + y1], [642 + x1, 92 + y1], [562 + x1, 92 + y1]],
      [[562 + x1, 92 + y1], [478 + x1, 92 + y1], [490 + x1, 214 + y1], [584 + x1, 300]],
      [[584 + x1, 300], [678 + x1 + extra * 0.26, 386 + extra * 0.24], [548 + extra, 640 + extra * 0.02], you],
      [you, [890 + extra, 748], [976 + extra, 760], [972 + extra, 660]],
      [[972 + extra, 660], [969 + extra, 590], [975 + extra, 540], stock],
      [stock, [1100 + extra, 500], [1186 + x2, 520 + y2], [1192 + x2, 430 + y2]],
      [[1192 + x2, 430 + y2], [1196 + x2, 370 + y2], [1118 + x2, 366 + y2], [1118 + x2, 440 + y2]],
      [[1118 + x2, 440 + y2], [1118 + x2, 560], [1120 + extra, 700], cash],
      // past the edge of the screen
      [cash, [1420 + extra, 748], [1400 + extra, 520], [1900 + extra, 470]],
    ];
  },
});

export const PHONE: IntroLayout = {
  width: 390,
  height: 470,
  keep: 392,
  mark: { x: 44, y: 28, size: 0.46 },
  people: [
    { x: 23, y: 186, size: 0.52, card: [93, 137] },
    { x: 143, y: 84, size: 0.42, card: [212, 42] },
    { x: 217, y: 200, size: 0.52, card: [312, 150] },
  ],
  sees: null,
  aiCard: [236, -8],
  cardSize: 0.68,
  wire: 0.52,
  route: (sway, dot) => {
    const [x1, y1, x2, y2] = [sway(1, 0) / 2, sway(2, 1) / 2, sway(2, 2) / 2, sway(1, 3) / 2];
    const [you, stock, cash] = [[101, 334], [206, 204], [295, 348]] as const;
    return [
      [dot, [dot[0] + 28, dot[1] - 9], [96 + x1, 44 + y1], [116 + x1, 52 + y1]],
      [[116 + x1, 52 + y1], [142 + x1, 62 + y1], [148 + x1, 22 + y1], [122 + x1, 22 + y1]],
      [[122 + x1, 22 + y1], [92 + x1, 22 + y1], [98 + x1, 72 + y1], [72 + x1, 98]],
      [[72 + x1, 98], [10, 160], [-6, 310], you],
      [you, [146, 354], [180, 350], [178, 292]],
      [[178, 292], [177, 254], [176, 220], stock],
      [stock, [240, 198], [270 + x2, 204 + y2], [272 + x2, 160 + y2]],
      [[272 + x2, 160 + y2], [274 + x2, 130 + y2], [240 + x2, 130 + y2], [240 + x2, 164 + y2]],
      [[240 + x2, 164 + y2], [240 + x2, 250], [234, 330], cash],
      [cash, [346, 360], [350, 260], [700, 240]],
    ];
  },
};

const STEPS = 46;
const AT = { you: 4 * STEPS, stock: 6 * STEPS, cash: 9 * STEPS, out: 10 * STEPS };

export const part = (now: number, from: number, to: number) => Math.min(1, Math.max(0, (now - from) / (to - from)));
export const settle = (x: number) => 1 - (1 - x) ** 3;
const glide = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);
export const spring = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2 ** (-9 * x) * Math.sin((x * 9 - 0.75) * 2.09));

/** The time inside the story; 0 while the page is still opening. */
export const storyAt = (now: number) => (now < OPEN ? 0 : (now - OPEN) % ROUND);

/** The dYna logo (components/dyna-brand.tsx) around its middle: its dots as a Y, and as the triangle that turns. */
export const LOGO_Y: readonly Point[] = [[-40, -42], [40, -42], [0, 52]];
const LOGO_TURNING: readonly Point[] = [[-34.6, 20], [34.6, 20], [0, -40]];
const BEATS = [[0.3, 1], [0.4, 1.22], [0.5, 0.9], [0.6, 1.22], [0.7, 0.9], [0.74, 1]] as const;

/** The logo opens and moves the way it does in the chat; once in each story it turns. */
export function logoAt(now: number) {
  const time = part(storyAt(now), 7.6, 11.8);
  const turning = glide(part(time, 0.12, 0.3)) * (1 - glide(part(time, 0.74, 0.9)));
  const out = glide(part(now, 0.25, 0.95));
  let beat = 1;
  BEATS.slice(1).forEach(([end, to], i) => {
    const [start, from] = BEATS[i];
    if (time > start) beat = from + (to - from) * glide(part(time, start, end));
  });
  return {
    dots: LOGO_Y.map(([x, y], i): Point => [(x + (LOGO_TURNING[i][0] - x) * turning) * out, (y + (LOGO_TURNING[i][1] - y) * turning) * out]),
    middle: settle(part(now, 0, 0.3)),
    lines: part(now, 0.8, 1.2) * (1 - turning),
    dotSize: out === 0 ? 0 : 8 + 4 * out,
    angle: 360 * glide(part(time, 0.3, 0.74)),
    beat,
  };
}

/** Where the wire leaves the logo: always its right dot, also while the logo turns. */
function wireDot({ mark }: IntroLayout, now: number): Point {
  const { dots, angle, beat } = logoAt(now);
  const [x, y] = dots[1];
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const size = mark.size * beat;
  return [mark.x + (x * cos - y * sin) * size, mark.y + (x * sin + y * cos) * size];
}

export function wirePoints(layout: IntroLayout, now: number): Point[] {
  const turn = (2 * Math.PI) / SWAY;
  const out: Point[] = [];
  layout.route((speed, start) => Math.sin(now * turn * speed + start) * 6, wireDot(layout, now)).forEach(([a, b, c, d], curve) => {
    for (let step = curve === 0 ? 0 : 1; step <= STEPS; step += 1) {
      const u = step / STEPS;
      const v = 1 - u;
      const on = (axis: 0 | 1) => v * v * v * a[axis] + 3 * v * v * u * b[axis] + 3 * v * u * u * c[axis] + u * u * u * d[axis];
      out.push([on(0), on(1)]);
    }
  });
  return out;
}

/** The outline of the wire between two points of it, a little thicker and thinner like a brush. */
export function brush(points: readonly Point[], from: number, to: number, size: number, thinner = 0): string {
  const last = Math.min(Math.floor(to), points.length - 1);
  if (last - from < 2) return "";
  const left: string[] = [];
  const right: string[] = [];
  for (let i = from; i <= last; i += 1) {
    const before = points[Math.max(i - 1, 0)];
    const after = points[Math.min(i + 1, points.length - 1)];
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    const length = Math.hypot(dx, dy) || 1;
    const half = (7.6 + 2.2 * Math.sin(i / 23) + 1.3 * Math.sin(i / 9 + 2) - thinner) * size * Math.min(1, (last - i + 2) / 9);
    const [nx, ny] = [(-dy / length) * half, (dx / length) * half];
    left.push(`${(points[i][0] + nx).toFixed(1)} ${(points[i][1] + ny).toFixed(1)}`);
    right.push(`${(points[i][0] - nx).toFixed(1)} ${(points[i][1] - ny).toFixed(1)}`);
  }
  return `M${left.join("L")}L${right.reverse().join("L")}Z`;
}

/** How far the wire has come out of the logo while the page opens. */
export const grownTo = (now: number) =>
  AT.you * part(now, 1.1, 2.4) + (AT.stock - AT.you) * part(now, 2.4, 3.1) + (AT.cash - AT.stock) * part(now, 3.1, 3.9) + (AT.out - AT.cash) * part(now, 3.9, 4.3);

/** seconds into the story: the message is on its way to the AI, then the AI answers. Slow enough to follow with the eye. */
const ASK = [5.1, 8.1] as const;
const ANSWER = 11.2;

/** The answer of the AI runs along the wire: to the salesman, the owner and accounts. */
const answerTo = (story: number) =>
  AT.you * glide(part(story, ANSWER, 14)) + (AT.stock - AT.you) * glide(part(story, 14.2, 15.8)) + (AT.cash - AT.stock) * glide(part(story, 16, 18));

/** The coloured part of the wire: first the message goes back to the logo, then the answer goes to everyone. */
export function dataLine(story: number): { from: number; to: number } {
  if (story < ANSWER) return { from: Math.round(AT.you * (1 - glide(part(story, ...ASK)))), to: AT.you };
  return { from: 0, to: Math.max(AT.you, answerTo(story)) };
}

/** One of the signs on the wire: its place, and how visible it is (0 to 1). One goes to the AI, three come back. */
export function cargoAt(story: number, index: number): { at: number; show: number } {
  const asking = story < ANSWER;
  const at = asking ? AT.you * (1 - glide(part(story, ...ASK))) : answerTo(story - index * 0.4);
  const away = Math.min(...[0, AT.you, AT.stock, AT.cash].map((stop) => Math.abs(at - stop)));
  return { at: Math.round(at), show: asking && index > 0 ? 0 : Math.min(1, away / 20) };
}

/** How busy each person is with the phone, 0 to 1: the salesman, the owner, accounts. */
export const busyAt = (story: number): readonly number[] => [
  part(story, 2.9, 3.1) * (1 - part(story, 5, 5.4)),
  Math.max(part(story, 0.1, 0.3) * (1 - part(story, 1.2, 1.6)), part(story, 15.7, 16) * (1 - part(story, 17.2, 17.8))),
  Math.max(part(story, 1.7, 1.9) * (1 - part(story, 2.3, 2.7)), part(story, 17.9, 18.2) * (1 - part(story, 19.2, 19.8))),
];

export type Said = { at: number; who: string; text: string; ask?: "Allow" | "Saved" };
/** What the small cards say, and when: three people of one shop, and the AI. */
export const TALK: readonly (readonly Said[])[] = [
  [
    { at: 1.1, get who() { return t("Salesman"); }, get text() { return t("Joined the shop"); } },
    { at: 3, get who() { return t("Salesman"); }, get text() { return said(); } },
    { at: 4.1, get who() { return t("Salesman"); }, get text() { return said(); }, ask: "Allow" },
    { at: 4.9, get who() { return t("Salesman"); }, get text() { return said(); }, ask: "Saved" },
    { at: 14, get who() { return t("Salesman · Stock"); }, get text() { return t("3 pieces left"); } },
  ],
  [
    { at: 0.2, get who() { return t("Owner"); }, get text() { return t("Invited 2 people"); } },
    { at: 15.8, get who() { return t("Owner · Just now"); }, get text() { return t("Salesman sold 5 pieces"); } },
  ],
  [
    { at: 1.7, get who() { return t("Accounts"); }, get text() { return t("Joined the shop"); } },
    { at: 18, get who() { return t("Accounts · Cash"); }, text: "+ PKR 4,500" },
  ],
  [
    { at: 8, get who() { return t("AI agents"); }, get text() { return t("Updating stock and cash"); } },
    { at: 10.7, get who() { return t("AI agents"); }, get text() { return t("Records updated"); } },
  ],
];
/** The end of the story: what each of them can see. "short" is for the card on a small screen. The words follow the roles of the app (ROLE_TEXT). */
export const SEES: readonly (Said & { short: Said })[] = [
  { at: 19.6, get who() { return t("Salesman"); }, get text() { return t("Sees stock and own sales"); }, short: { at: 19.6, get who() { return t("Salesman sees"); }, get text() { return t("Stock, own sales"); } } },
  { at: 19.2, get who() { return t("Owner"); }, get text() { return t("Sees everything"); }, short: { at: 19.2, get who() { return t("Owner sees"); }, get text() { return t("Everything"); } } },
  { at: 20, get who() { return t("Accounts"); }, get text() { return t("Sees sales, cash and bills"); }, short: { at: 20, get who() { return t("Accounts sees"); }, get text() { return t("Sales, cash, bills"); } } },
];
/** seconds into the story: everything goes away and it starts again */
export const END = 23;
/** The newest line of a card. */
export const saidAt = (story: number, lines: readonly Said[]) => lines.findLast((line) => story >= line.at) ?? lines[0];
