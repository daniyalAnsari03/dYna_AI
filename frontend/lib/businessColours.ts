/**
 * The shade of a colour name, also as shops here write it. Only for the small colour boxes on the screen:
 * the name a person wrote stays as it is, and a name that is not known has no shade.
 */
const SHADES: readonly (readonly [string, string])[] = [
  ["#3b6fc4", "blue, neela, nila, neeli, nili"],
  ["#0c0c0c", "black, kala, kaala, kali, siyah, siah"],
  ["#c0392b", "red, laal, lal, surkh"],
  ["#f4f4f2", "white, safed, safaid, sufaid"],
  ["#3f8a55", "green, hara, sabz, hari"],
  ["#e08fb0", "pink, gulabi, baby pink"],
  ["#d98a94", "tea pink, t pink"],
  ["#b0246f", "marjanda, marjenda, marjinda"],
  ["#7d2438", "maroon, mehrun, mehroon, mahroon, marun, maroon red, burgundy, wine"],
  ["#d8c3a0", "beige, bej, khaki light"],
  ["#24365f", "navy, navy blue, surmai blue"],
  ["#d3a02f", "mustard, sarson, sarsoon"],
  ["#8b8b8b", "grey, gray, surmai, salaiti, slaty, saleti, slate"],
  ["#f0b594", "peach, aarhu, aaru"],
  ["#6b3a7d", "purple, begni, baingani, bengani, baigani, bengni, begani, baingni, bangni"],
  ["#54285f", "jamni, jamani, jamuni, jaamni, jamun, plum"],
  ["#6e2f52", "falsa, phalsa, falsai, falsay"],
  ["#c2277f", "magenta, majenta, majanta, majenda, shocking pink, shocking, rani, rani pink, hot pink"],
  ["#a98bc9", "lilac, lavender, lawender, lavendar, mauve"],
  ["#1fa3a8", "firozi, ferozi, feroozi, firoza, feroza, ferozy, turquoise"],
  ["#156f75", "teal, zinc green"],
  ["#8a9ba3", "zinc, zink, steel grey, steel gray"],
  ["#8fc7e6", "sky blue, sky, asmani, aasmani, light blue"],
  ["#2446b8", "royal blue, royal, electric blue"],
  ["#7fb9a2", "sea green, c green, mint, mint green, pista, pistachio"],
  ["#12442f", "bottle green, bottle, dark green"],
  ["#1d9a6c", "emerald, zamurd, zamrud, zamurrad"],
  ["#b5cc62", "angoori, anguri, angori, lime, parrot light"],
  ["#5cb531", "parrot, parrot green, tota, tote, toti"],
  ["#7d7b3c", "mehndi, mehendi, mehandi, henna, olive, olive green, zaitooni"],
  ["#f2cf3a", "yellow, peela, pila, peeli, zard"],
  ["#f3df8b", "lemon, lemon yellow, nimbu"],
  ["#e67a24", "orange, narangi, malta, maltai, kinnu"],
  ["#e59a86", "coral, salmon, gajri, gajari, gajree"],
  ["#a8481f", "rust, zang"],
  ["#c45a3b", "brick, terracotta, eent"],
  ["#6b4226", "brown, bhura, bhoora, bura, chocolate, choclate, coffee, dark brown"],
  ["#b98a5a", "camel, tan, light brown"],
  ["#dcc6a2", "badami, almond"],
  ["#e6c1a3", "skin, skin color, nude"],
  ["#f1e8d2", "cream, off white, offwhite, half white, ivory, motia"],
  ["#eadfc9", "fawn, fon"],
  ["#a89a6b", "khaki, khakhi"],
  ["#c99a2e", "gold, golden, sunehri, sunehra, sona"],
  ["#c4c7cb", "silver, chandi"],
  ["#9b6a3c", "copper, tamba, bronze"],
  ["#3a3d42", "charcoal, dark grey, dark gray"],
  ["#b0707c", "dusty pink, rose, onion, piazi, pyazi, piyazi, pyaazi"],
];
const plain = (word: string) => word.toLowerCase().replace(/[.\-_/]+/g, " ").replace(/\s+/g, " ").replace(/ (colou?r|rang)$/, "").trim();
const HUES: ReadonlyMap<string, string> = new Map(SHADES.flatMap(([hue, names]) => names.split(", ").map((name) => [name, hue] as const)));

const DARK = /^(dark|deep|gehra|gehri|gahra|gahri|tez) /;
const LIGHT = /^(light|halka|halki|soft|pale) /;
const toward = (hue: string, end: number, part: number) =>
  `#${[1, 3, 5].map((at) => Math.round(parseInt(hue.slice(at, at + 2), 16) * (1 - part) + end * part).toString(16).padStart(2, "0")).join("")}`;

/** "Begni", "t.pink", "dark begni"; undefined for a word that is not a known colour */
export function hueOf(word: string | null | undefined): string | undefined {
  const name = plain(word ?? "");
  const own = HUES.get(name);
  if (own !== undefined) return own;
  const base = HUES.get(name.replace(DARK, "").replace(LIGHT, ""));
  if (base === undefined) return undefined;
  return DARK.test(name) ? toward(base, 0, 0.35) : toward(base, 255, 0.4);
}
