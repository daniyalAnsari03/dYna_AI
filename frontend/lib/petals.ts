/** The motion of the dYna Business mark: three petals in the shape of a Y, in four styles. */
export const PETAL = "M0 -3 C-13 -15 -12 -40 0 -45 C12 -40 13 -15 0 -3Z";
export const PETAL_COLOURS = ["#d97757", "#eeab91", "#bd5e40"] as const;
/** seconds of one round */
export const PETAL_ROUND = 4.2;
/** 0 each follows the next, 1 through the middle, 2 two change places, 3 a turn in depth */
export const PETAL_STYLES = 4;

const PLACES = [-60, 60, 180];
const PAIRS = [[0, 1], [1, 2], [2, 0]] as const;
const PETALS = [0, 1, 2];

/** th: the angle of its place, d: pushed out, s: size, o: how solid, z: which one is in front, flat: seen from the side */
type State = { th: number; d: number; spin: number; s: number; o: number; z: number; flat: number };
/** One petal as it is drawn. */
export type Drawn = { transform: string; colour: string; opacity: number };

const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10));

function stateOf(style: number, petal: number, seconds: number): State {
  const part = (((seconds / PETAL_ROUND) % 1) + 1) % 1;
  const now: State = { th: PLACES[petal]!, d: 0, spin: 0, s: 1, o: 1, z: 0, flat: 1 };
  if (style === 3) {
    now.th += 360 * part;
    const depth = Math.cos(((now.th - 180) * Math.PI) / 180);
    const tilt = Math.sin(Math.PI * part) ** 2;
    return { ...now, s: 1 + 0.26 * depth * tilt, o: 1 - (0.4 * tilt * (1 - depth)) / 2, z: depth * tilt, flat: 1 - 0.45 * tilt, d: 5 * tilt };
  }
  const steps = part * (style === 2 ? 6 : 3);
  const step = Math.floor(steps);
  const inStep = steps - step;
  if (style === 0) {
    const moved = ease((inStep - petal * 0.11) / 0.68);
    const push = Math.sin(Math.PI * moved);
    return { ...now, th: now.th + 120 * (step + moved), d: 6 * push, s: 1 + 0.1 * push, z: moved };
  }
  if (style === 1) {
    const moved = ease((inStep - 0.08) / 0.78);
    const push = Math.sin(Math.PI * moved);
    return { ...now, th: now.th + 120 * (step + moved), d: -9 * push, spin: 360 * moved, s: 1 - 0.46 * push };
  }
  const moved = ease((inStep - 0.05) / 0.85);
  const push = Math.sin(Math.PI * moved);
  let place = petal;
  for (let done = 0; done < step; done += 1) {
    const [a, b] = PAIRS[done % 3]!;
    place = place === a ? b : place === b ? a : place;
  }
  const [a, b] = PAIRS[step % 3]!;
  now.th = PLACES[place]!;
  if (place !== a && place !== b) return { ...now, s: 1 - 0.07 * push };
  const front = place === a;
  const way = (((PLACES[front ? b : a]! - now.th) % 360) + 540) % 360 - 180;
  return {
    ...now,
    th: now.th + way * moved,
    d: (front ? 13 : -13) * push,
    s: 1 + (front ? 0.22 : -0.24) * push,
    o: front ? 1 : 1 - 0.35 * push,
    z: front ? push : -push,
  };
}

const draw = (petal: number, { th, d, spin, s, flat }: State, opacity: number): Drawn => ({
  transform: `scale(1 ${flat}) rotate(${th}) translate(0 ${-d}) translate(0 -24) rotate(${spin}) scale(${s}) translate(0 24)`,
  colour: PETAL_COLOURS[petal]!,
  opacity,
});

/** The three petals at this second, the one behind first. */
export function petalsAt(style: number, seconds: number): Drawn[] {
  return PETALS.map((petal) => ({ petal, state: stateOf(style, petal, seconds) }))
    .sort((one, other) => one.state.z - other.state.z)
    .map(({ petal, state }) => draw(petal, state, state.o));
}

export const breathAt = (seconds: number) => 1 + 0.035 * Math.sin((2 * Math.PI * seconds * 2) / PETAL_ROUND);

/** Hands out the four styles in turn, so none comes twice in a row, also after the page was loaded again. */
export function styleTurn(key: string): () => number {
  let last: number | null = null;
  return () => {
    try {
      last ??= Number(window.localStorage.getItem(key) ?? -1);
    } catch {
      // a private window starts at the first one
    }
    const next = (Math.trunc(Number(last) || 0) + 1 + PETAL_STYLES) % PETAL_STYLES;
    last = next;
    try {
      window.localStorage.setItem(key, String(next));
    } catch {
      // it still turns while the page is open
    }
    return next;
  };
}
