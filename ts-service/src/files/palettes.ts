/**
 * Colour sets of the generated PDF and Excel files. Every layout can use every
 * set; `main` always carries white text and all inks are checked for contrast
 * in tests/files/palettes.test.ts.
 */
export type Palette = {
  /** strong colour of the design; white text stands on it */
  main: string;
  /** a second, lighter step of main (shapes on a cover) */
  main2: string;
  /** bars and marks */
  mid: string;
  /** light area with ink on it */
  soft: string;
  /** every second table row */
  stripe: string;
  accent: string;
  accentSoft: string;
  accentInk: string;
  ink: string;
  muted: string;
  line: string;
  /** warm or cool page colour of the Editorial and Budget designs */
  paper: string;
  /** text on main that is not pure white */
  onMain: string;
};

export const PALETTES = {
  navy: { main: "#14284b", main2: "#2b4675", mid: "#a9b6cc", soft: "#eef1f6", stripe: "#f5f7fa", accent: "#c8a24a", accentSoft: "#f6efdf", accentInk: "#5b4510", ink: "#1d2738", muted: "#5a6475", line: "#e3e7ee", paper: "#f7f8fb", onMain: "#d5ddec" },
  blue: { main: "#1f4e8c", main2: "#3a6cad", mid: "#a9c2e2", soft: "#eaf1fa", stripe: "#f5f8fd", accent: "#f0b429", accentSoft: "#fdf3d7", accentInk: "#5f4300", ink: "#17263a", muted: "#546375", line: "#dce5f0", paper: "#f6f9fd", onMain: "#dbe8f8" },
  green: { main: "#0f4c3a", main2: "#1d6b53", mid: "#a5c9b9", soft: "#e6f2ec", stripe: "#f3f9f6", accent: "#c9e265", accentSoft: "#eef5d3", accentInk: "#3f4d0c", ink: "#12241d", muted: "#4f6259", line: "#d9e6df", paper: "#f6faf5", onMain: "#d9ead9" },
  teal: { main: "#0b6e6e", main2: "#2a8a88", mid: "#a3cccb", soft: "#e4f0ef", stripe: "#f3f9f8", accent: "#e0864a", accentSoft: "#fbeadf", accentInk: "#7a3a10", ink: "#17302f", muted: "#4a6362", line: "#d5e4e3", paper: "#f5faf9", onMain: "#dcefee" },
  purple: { main: "#4a2350", main2: "#6d4174", mid: "#c9b0ce", soft: "#f6eff7", stripe: "#fbf7fb", accent: "#e0a34a", accentSoft: "#fbf0dd", accentInk: "#6b4410", ink: "#30243a", muted: "#6c5a72", line: "#e2d3e4", paper: "#fbf8fb", onMain: "#efe2f0" },
  orange: { main: "#b4532a", main2: "#c96f47", mid: "#e5bfac", soft: "#fbf2ea", stripe: "#fdf7f1", accent: "#3d5a4c", accentSoft: "#e6eee9", accentInk: "#264034", ink: "#33291f", muted: "#6b5a48", line: "#d9cdb9", paper: "#fbf7ef", onMain: "#fff7ec" },
  red: { main: "#8c1f2f", main2: "#ab4050", mid: "#dfb3ba", soft: "#f9ecee", stripe: "#fdf6f7", accent: "#c8a24a", accentSoft: "#f7f0de", accentInk: "#5b4510", ink: "#2e1a1e", muted: "#6e585c", line: "#ecdadd", paper: "#fcf8f5", onMain: "#f8e1e4" },
  pink: { main: "#a8326b", main2: "#c25488", mid: "#e4b4cb", soft: "#fbedf3", stripe: "#fef7fa", accent: "#3f5f7f", accentSoft: "#e8eef4", accentInk: "#24405c", ink: "#331c28", muted: "#735865", line: "#efd9e3", paper: "#fdf8fa", onMain: "#fde6ef" },
  gold: { main: "#7a5a12", main2: "#987631", mid: "#dcc88f", soft: "#f8f1de", stripe: "#fcf9f0", accent: "#22384f", accentSoft: "#e7edf3", accentInk: "#22384f", ink: "#2b2412", muted: "#675b40", line: "#e8dfc6", paper: "#fdfaf1", onMain: "#fbf2da" },
  black: { main: "#1b1b1b", main2: "#444444", mid: "#bdbdbd", soft: "#f1f1f0", stripe: "#f8f8f7", accent: "#d6402b", accentSoft: "#fbe9e5", accentInk: "#8a2413", ink: "#1b1b1b", muted: "#5f5f5f", line: "#dddddd", paper: "#faf9f7", onMain: "#e6e6e6" },
} as const satisfies Record<string, Palette>;

export type ColorName = keyof typeof PALETTES;
export const COLOR_NAMES = Object.keys(PALETTES) as [ColorName, ...ColorName[]];
