/** The moving picture of the first Business page: where things are and when they move. */

type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point];
export type IntroLayout = {
  width: number;
  height: number;
  /** how much of the height must be seen; below it are only clothes */
  keep: number;
  mark: { x: number; y: number; size: number };
  /** you, stock, cash: the place of each person and of the small card above */
  people: readonly { x: number; y: number; size: number; card: Point }[];
  cardSize: number;
  /** 1 is the full thickness of the wire */
  wire: number;
  /** ten curves: four to the first phone, two to the second, three to the third, one out */
  route: (sway: (speed: number, start: number) => number) => readonly Curve[];
};

/** seconds: the page opens once, then the story runs again and again */
export const OPEN = 4.6;
export const ROUND = 10;
/** a moment where everything is connected, for people who switched motion off */
export const STILL = OPEN + 8;
export const SAY = "Sold 5 pieces";

export const DESK: IntroLayout = {
  width: 1440,
  height: 900,
  keep: 900,
  mark: { x: 84, y: 176, size: 1 },
  people: [
    { x: 622, y: 376, size: 1.15, card: [794, 334] },
    { x: 900, y: 262, size: 0.9, card: [1036, 226] },
    { x: 1096, y: 398, size: 1.15, card: [1300, 358] },
  ],
  cardSize: 1,
  wire: 1,
  route: (sway) => {
    const [x1, y1, x2, y2] = [sway(1, 0), sway(2, 1), sway(2, 2), sway(1, 3)];
    const [from, you, stock, cash] = [[188, 198], [794, 704], [1035, 519], [1268, 726]] as const;
    return [
      [from, [300, 150], [430 + x1, 270 + y1], [548 + x1, 232 + y1]],
      [[548 + x1, 232 + y1], [650 + x1, 199 + y1], [652 + x1, 92 + y1], [572 + x1, 92 + y1]],
      [[572 + x1, 92 + y1], [488 + x1, 92 + y1], [500 + x1, 214 + y1], [590 + x1, 300]],
      [[590 + x1, 300], [676, 388], [548, 640], you],
      [you, [890, 748], [976, 760], [972, 660]],
      [[972, 660], [969, 590], [975, 540], stock],
      [stock, [1100, 500], [1186 + x2, 520 + y2], [1192 + x2, 430 + y2]],
      [[1192 + x2, 430 + y2], [1196 + x2, 370 + y2], [1118 + x2, 366 + y2], [1118 + x2, 440 + y2]],
      [[1118 + x2, 440 + y2], [1118 + x2, 560], [1120, 700], cash],
      // far past the edge, for wide screens
      [cash, [1420, 748], [1400, 520], [2300, 470]],
    ];
  },
};

export const PHONE: IntroLayout = {
  width: 390,
  height: 470,
  keep: 392,
  mark: { x: 20, y: 6, size: 0.42 },
  people: [
    { x: 23, y: 186, size: 0.52, card: [93, 137] },
    { x: 143, y: 84, size: 0.42, card: [212, 30] },
    { x: 217, y: 200, size: 0.52, card: [324, 150] },
  ],
  cardSize: 0.68,
  wire: 0.52,
  route: (sway) => {
    const [x1, y1, x2, y2] = [sway(1, 0) / 2, sway(2, 1) / 2, sway(2, 2) / 2, sway(1, 3) / 2];
    const [from, you, stock, cash] = [[64, 15], [101, 334], [206, 204], [295, 348]] as const;
    return [
      [from, [92, 4], [96 + x1, 44 + y1], [116 + x1, 52 + y1]],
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

export function wirePoints(layout: IntroLayout, now: number): Point[] {
  const turn = (2 * Math.PI) / ROUND;
  const out: Point[] = [];
  layout.route((speed, start) => Math.sin(now * turn * speed + start) * 6).forEach(([a, b, c, d], curve) => {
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

/** The coloured part of the wire: from the first phone to where the data is now. */
export function dataLine(story: number): { from: number; to: number } {
  const to =
    story < 4.4
      ? AT.you + (AT.stock - AT.you) * glide(part(story, 2.5, 4.4))
      : story < 7
        ? AT.stock + (AT.cash - AT.stock) * glide(part(story, 5, 6.9))
        : AT.cash + (AT.out - AT.cash) * glide(part(story, 7.3, 8.2));
  return { from: AT.you, to };
}

/** One of the three signs that travel on the wire: its place, and how visible it is (0 to 1). */
export function cargoAt(story: number, index: number): { at: number; show: number } {
  const late = index * 0.3;
  const at =
    story < 4.95
      ? AT.you + (AT.stock - AT.you) * glide(part(story, 2.5 + late, 4.4 + late))
      : AT.stock + (AT.cash - AT.stock) * glide(part(story, 5 + late, 6.9 + late));
  const away = Math.min(Math.abs(at - AT.you), Math.abs(at - AT.stock), Math.abs(at - AT.cash));
  return { at: Math.round(at), show: story > 2.5 && story < 7.7 ? Math.min(1, away / 20) : 0 };
}

/** How busy each person is with the phone, 0 to 1. */
export const busyAt = (story: number): readonly number[] => [
  part(story, 0.3, 0.5) * (1 - part(story, 2.2, 2.5)),
  part(story, 4.2, 4.5) * (1 - part(story, 6, 6.6)),
  part(story, 6.8, 7.1) * (1 - part(story, 8.4, 9)),
];
