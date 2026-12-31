"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { t } from "@/lib/businessWords";
import Icon, { type IconName } from "@/components/ui/icons";
import {
  brush, busyAt, cargoAt, dataLine, END, grownTo, logoAt, LOGO_Y, OPEN, part, said, saidAt, SEES, settle, spring, STILL, storyAt, SWAY, TALK, wirePoints, type IntroLayout,
} from "./introWire";
import { BusinessMark, LogoShape } from "./parts";

/**
 * Three people with their phones, joined by one wire that comes out of the logo.
 * The colours of the people are the ones of the approved picture (docs/business-workspace-design/first-page).
 */

const INK = "#1b1613";
const CLAY = "#d97757";
const STONE = "#c9c8c3";
const HAIR = "#3f322c";
const HEAD = "M103 88C101 46 125 27 151 27C182 27 200 50 198 90C196 128 176 152 151 152C125 152 105 126 103 88Z";
const BODY = "M14 1400V470C8 330 26 226 112 190Q150 214 190 190C274 226 292 330 286 470V1400Z";
const SLEEVES = [
  "M40 1400V480C36 400 56 344 104 316L128 344C98 366 92 420 94 480V1400Z",
  "M262 1400V480C266 400 246 344 198 316L174 344C204 366 210 420 208 480V1400Z",
];
function Ink({ d, width = 4.5, color = INK }: { d: string; width?: number; color?: string }) {
  return <path d={d} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
}

type Look = { turn: number; skin: string; top: string; fold: string; mouth?: string; neck?: ReactNode; under?: ReactNode; over: ReactNode };
const PEOPLE: readonly Look[] = [
  {
    turn: 7, skin: "#d9a184", top: "#8a4a35", fold: "#642f20", mouth: "#d9a184",
    neck: <Ink d="M128 196Q151 222 174 196M151 212V300" color="#642f20" />,
    over: (
      <g fill={HAIR}>
        <path d="M100 92C88 44 112 14 152 15C194 14 214 48 201 94C199 76 193 64 184 58C164 66 138 62 122 53C112 62 104 72 100 92Z" />
        <path d="M102 92C102 134 126 160 152 160C178 160 200 132 199 92C195 112 186 116 178 113C166 107 142 107 130 113C120 117 107 112 102 92Z" />
      </g>
    ),
  },
  {
    turn: 0, skin: "#e8bea6", top: "#4a4845", fold: "#2c2b29",
    under: (
      <>
        <path fill={STONE} d="M151 8C96 8 82 56 86 98C88 140 62 172 50 212C92 256 212 256 252 212C240 172 214 140 216 98C220 56 206 8 151 8Z" />
        <Ink d="M96 150C120 188 186 186 226 214M90 178C110 208 150 222 190 232" width={4} color="#8d8c88" />
      </>
    ),
    over: <Ink d="M104 84C106 46 128 28 151 28C176 28 196 46 198 84" width={5} color="#8d8c88" />,
  },
  {
    turn: -7, skin: "#c08a6c", top: STONE, fold: "#8d8c88",
    neck: <Ink d="M126 198Q151 228 176 198" width={6} color="#8d8c88" />,
    over: (
      <>
        <path fill={HAIR} d="M101 100C96 84 97 72 102 64L200 64C205 74 205 86 200 100C196 92 194 84 193 74L110 74C108 84 105 92 101 100Z" />
        <g fill={CLAY}>
          <path d="M98 70C94 30 118 10 152 10C186 10 208 32 203 70Z" />
          <path d="M206 70C176 58 116 58 82 76C76 82 82 88 92 85C126 74 170 74 204 80C210 80 212 74 206 70Z" />
        </g>
        <Ink d="M99 68C130 58 172 58 203 68" width={3.5} color="#a9543a" />
      </>
    ),
  },
];
/** who is drawn first: the person at the back */
const DEPTH = [1, 0, 2];

function Face({ look }: { look: Look }) {
  const x = 151 + look.turn;
  const side = look.turn < 0 ? -1 : 1;
  return (
    <>
      <Ink d={`M${x - 34} 76Q${x - 24} 69 ${x - 14} 74M${x + 14} 74Q${x + 24} 69 ${x + 34} 76`} />
      <circle cx={x - 22} cy="98" r="4.6" fill={INK} />
      <circle cx={x + 24} cy="98" r="4.6" fill={INK} />
      <Ink d={`M${x - 33} 95Q${x - 23} 88 ${x - 13} 95M${x + 13} 95Q${x + 23} 88 ${x + 33} 95`} width={4} />
      <Ink d={`M${x + 2 * side} 94Q${x + 9 * side} 110 ${x} 112`} width={3.6} />
      <Ink d={`M${x - 13} 126Q${x} 137 ${x + 13} 126`} width={4.2} color={look.mouth ?? INK} />
    </>
  );
}

function Fingers({ x, skin }: { x: number; skin: string }) {
  return [272, 289, 306, 323].map((y, i) => (
    <rect key={y} x={x - [0, 2, 1, -1][i]} y={y + (x > 150 ? 4 : 0)} width={[34, 38, 36, 32][i]} height="15" rx="7.5" fill={skin} stroke={INK} strokeWidth="2.6" />
  ));
}

const CARGO: readonly IconName[] = ["sale", "box", "cash"];
const CARDS: readonly (IconName | null)[] = ["sale", "users", "cash", null];

/** Everything that moves is found by its data-part, so React draws the picture only once. */
function paint(root: HTMLElement, layout: IntroLayout, now: number) {
  const all = (name: string) => root.querySelectorAll<SVGElement | HTMLElement>(`[data-part="${name}"]`);
  const move = (el: Element | undefined, transform: string) => el?.setAttribute("transform", transform);
  const story = storyAt(now);
  const points = wirePoints(layout, now);
  const turn = (2 * Math.PI) / SWAY;
  const grown = grownTo(now);

  const { x, y, size } = layout.mark;
  const logo = logoAt(now);
  move(all("mark")[0], `translate(${x} ${y}) scale(${size * logo.beat}) rotate(${logo.angle})`);
  const lines = all("logo-line");
  all("logo-dot").forEach((el, i) => {
    const [dx, dy] = logo.dots[i];
    move(el, `translate(${dx} ${dy})`);
    el.setAttribute("r", String(logo.dotSize));
    lines[i].setAttribute("d", `M${dx} ${dy}L0 0`);
    lines[i].style.opacity = String(logo.lines);
  });
  const [middle] = all("logo-middle");
  middle.setAttribute("r", String(8 * logo.middle));
  middle.style.opacity = String(now < 1.2 ? 1 : logo.lines);

  all("wire")[0].setAttribute("d", brush(points, 0, grown, layout.wire));
  // it comes out of the logo in the colour of the logo, then cools down
  const fresh = 1 - part(now, 4.1, 4.8);
  all("fresh")[0].setAttribute("d", fresh > 0 ? brush(points, 0, grown, layout.wire, 0.6) : "");
  all("fresh")[0].style.opacity = String(fresh);
  const line = dataLine(story);
  all("data")[0].setAttribute("d", story > 5.1 ? brush(points, line.from, line.to, layout.wire, 0.4) : "");
  all("data")[0].style.opacity = String(1 - part(story, END, END + 0.6));
  all("cargo").forEach((el, i) => {
    const { at, show } = cargoAt(story, i);
    move(el, `translate(${points[at][0]} ${points[at][1]}) scale(${(0.4 + 0.6 * show) * Math.max(layout.wire, 0.62)})`);
    el.style.opacity = String(show);
  });

  const busy = busyAt(story);
  PEOPLE.forEach((look, i) => {
    const own = i * 2.1;
    const breath = Math.sin(now * turn * 3 + own);
    const tap = (0.25 + busy[i]) * Math.sin(now * turn * 30 + own);
    const seen = settle(part(now, [2, 2.75, 3.4][i], [2.7, 3.45, 4.1][i]));
    all(`person${i}`).forEach((el) => {
      move(el, `translate(0 ${70 * (1 - seen)})`);
      el.style.opacity = String(seen);
    });
    all(`body${i}`).forEach((el) => move(el, `translate(0 ${breath * 1.4})`));
    const lean = i === 1 ? 1.6 : look.turn < 0 ? -4 : 4;
    move(all(`head${i}`)[0], `translate(0 ${20 + breath * 2.6}) rotate(${lean + 1.8 * Math.sin(now * turn * 2 + own) + busy[i] * 1.6} 151 170)`);
    move(all(`hands${i}`)[0], `translate(0 ${breath * 1.2}) rotate(${busy[i] * 1.6 * Math.sin(story * turn * 14)} 151 300)`);
    move(all(`left${i}`)[0], `translate(${tap * 1.6} ${-tap})`);
    move(all(`right${i}`)[0], `translate(${-tap * 1.6} ${tap * 1.4})`);
  });

  const write = (el: Element, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const [who, says, asks] = [all("who"), all("said"), all("ask")];
  all("card").forEach((el, i) => {
    const lines = layout.sees === null && i < 3 ? [...TALK[i], SEES[i].short] : TALK[i];
    const line = saidAt(story, lines);
    const [cx, cy] = layout.people[i]?.card ?? layout.aiCard;
    const first = TALK[i][0].at;
    const end = i === 3 ? 12.4 : END;
    el.style.opacity = String(now < OPEN ? 0 : part(story, first, first + 0.15) * (1 - part(story, end, end + 0.5)));
    // it jumps a little when it says something new
    const fresh = line.at === first ? 0.7 + 0.3 * spring(part(story, first, first + 0.6)) : line.ask === "Allow" ? 1 : 0.93 + 0.07 * spring(part(story, line.at, line.at + 0.5));
    el.style.transform = `translate(${cx}px, ${cy - 6 * layout.cardSize * Math.sin(now * 1.9 + i * 2)}px) translateX(-50%) scale(${fresh * layout.cardSize})`;
    write(who[i], line.who);
    write(says[i], line.text === said() ? said().slice(0, Math.ceil(said().length * part(story, 3.1, 4))) : line.text);
    write(asks[i], line.ask ? t(line.ask) : "");
    asks[i].dataset.ask = line.ask ?? "";
    asks[i].style.transform = line.ask === "Allow" ? `scale(${1 - 0.12 * part(story, 4.7, 4.85)})` : "";
  });
  all("sees").forEach((el, i) => {
    if (layout.sees === null) return;
    const [cx, cy] = layout.sees[i];
    const from = SEES[i].at;
    // it comes down out of the phone
    const out = settle(part(story, from, from + 0.5));
    el.style.opacity = String(now < OPEN ? 0 : part(story, from, from + 0.25) * (1 - part(story, END, END + 0.5)));
    el.style.transform = `translate(${cx}px, ${cy - 34 * (1 - out)}px) translateX(-50%) scale(${0.7 + 0.3 * out})`;
  });
}

/**
 * Runs the picture. "words" are the parts of the page around it that come in while it opens:
 * data-word rises out of its line, data-rise comes in after them.
 */
function useMotion(layout: IntroLayout) {
  const box = useRef<HTMLDivElement>(null);
  // a new window size changes the layout, but the picture goes on where it was
  const start = useRef<number | null>(null);
  useLayoutEffect(() => {
    const root = box.current;
    const page = root?.closest<HTMLElement>("[data-intro]");
    if (!root || !page) return;
    const words = page.querySelectorAll<HTMLElement>("[data-word]");
    const later = page.querySelectorAll<HTMLElement>("[data-rise]");
    const draw = (now: number) => {
      paint(root, layout, now);
      if (now > OPEN + 0.2 && page.dataset.intro === "open") return;
      words.forEach((el, i) => {
        el.style.transform = `translateY(${105 * (1 - settle(part(now, 0.35 + i * 0.11, 1.05 + i * 0.11)))}%)`;
      });
      later.forEach((el, i) => {
        const seen = settle(part(now, 1.3 + i * 0.2, 1.9 + i * 0.2));
        el.style.opacity = String(seen);
        el.style.transform = `translateY(${18 * (1 - seen)}px)`;
      });
      page.dataset.intro = now > OPEN ? "open" : "";
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      draw(STILL);
      return;
    }
    let frame = 0;
    const next = (time: number) => {
      start.current ??= time;
      draw((time - start.current) / 1000);
      frame = requestAnimationFrame(next);
    };
    draw(start.current === null ? 0 : (performance.now() - start.current) / 1000);
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [layout]);
  return box;
}

/** The picture itself, in the units of its layout. Only a decoration: the words of the page say it all. */
export default function IntroScene({ layout }: { layout: IntroLayout }) {
  const box = useMotion(layout);
  const place = (i: number) => {
    const { x, y, size } = layout.people[i];
    return `translate(${x} ${y}) scale(${size})`;
  };
  return (
    <div ref={box} aria-hidden="true" className="pointer-events-none absolute inset-0">
      <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} className="absolute inset-0 overflow-visible">
        {DEPTH.map((i) => {
          const look = PEOPLE[i];
          return (
            <g key={i} transform={place(i)}>
              <g data-part={`person${i}`}>
                <g data-part={`body${i}`}>
                  <path fill={look.top} d={BODY} />
                  <path fill={look.skin} d="M126 138V194Q151 222 177 194V138Z" />
                  {look.neck}
                </g>
                <g data-part={`head${i}`}>
                  {look.under ?? (
                    <g fill={look.skin}>
                      <ellipse cx="102" cy="96" rx="9" ry="13" />
                      <ellipse cx="200" cy="96" rx="9" ry="13" />
                    </g>
                  )}
                  <path fill={look.skin} d={HEAD} />
                  {look.over}
                  <Face look={look} />
                </g>
                <g data-part={`body${i}`}>
                  {SLEEVES.map((d) => (
                    <path key={d} fill={look.top} stroke={look.fold} strokeWidth="4" d={d} />
                  ))}
                </g>
              </g>
            </g>
          );
        })}
        <path data-part="wire" fill="var(--card-line)" />
        <path data-part="fresh" fill="var(--logo)" />
        <path data-part="data" fill="var(--logo)" />
        {DEPTH.map((i) => (
          <g key={i} transform={place(i)}>
            <g data-part={`person${i}`}>
              <g data-part={`hands${i}`}>
                <path
                  fill={PEOPLE[i].skin}
                  d="M98 322C92 296 100 272 116 268L132 330L126 346ZM204 322C210 296 202 272 186 268L170 330L176 346Z"
                />
                <rect x="113" y="226" width="76" height="126" rx="14" fill="#101010" stroke="#f0efec" strokeWidth="3.5" />
                <g transform="translate(151 264) scale(.26)">
                  <LogoShape />
                </g>
                <g data-part={`left${i}`}>
                  <Fingers x={98} skin={PEOPLE[i].skin} />
                </g>
                <g data-part={`right${i}`}>
                  <Fingers x={170} skin={PEOPLE[i].skin} />
                </g>
              </g>
            </g>
          </g>
        ))}
        {CARGO.map((name) => (
          <g key={name} data-part="cargo" className="text-btn-text">
            <circle r="21" fill="var(--btn)" />
            <g transform="translate(-11 -11)">
              <Icon name={name} size={22} />
            </g>
          </g>
        ))}
        <g data-part="mark">
          {LOGO_Y.map((_, i) => (
            <path key={i} data-part="logo-line" stroke={i === 1 ? "#EDB29C" : CLAY} strokeWidth="5" strokeLinecap="round" />
          ))}
          <circle data-part="logo-middle" fill="#F0B9A3" />
          {LOGO_Y.map((_, i) => (
            <circle key={i} data-part="logo-dot" fill={CLAY} />
          ))}
        </g>
      </svg>
      {CARDS.map((icon, i) => (
        <div
          key={i}
          data-part="card"
          className="absolute left-0 top-0 flex origin-[50%_120%] items-center gap-[11px] whitespace-nowrap rounded-2xl border border-card-line bg-card py-[9px] pl-2.5 pr-4 text-left text-[15.5px] font-semibold leading-[1.3] shadow-[var(--shadow-pop)]"
        >
          <span className="grid size-9 place-items-center rounded-[10px] bg-card-icon-bg">
            {icon === null ? <BusinessMark size={25} /> : <Icon name={icon} size={19} />}
          </span>
          <span className="min-w-[104px]">
            <span data-part="who" className="block text-[12.5px] font-normal text-text-secondary" />
            <span data-part="said" className="block min-h-[1.3em]" />
          </span>
          <span
            data-part="ask"
            className="rounded-[9px] px-[13px] py-1.5 text-[13px] empty:hidden data-[ask=Allow]:bg-btn data-[ask=Saved]:bg-ok-bg data-[ask=Allow]:text-btn-text data-[ask=Saved]:text-ok"
          />
        </div>
      ))}
      {layout.sees !== null &&
        SEES.map((line) => (
          <div
            key={line.who}
            data-part="sees"
            className="absolute left-0 top-0 flex origin-top items-center gap-2 whitespace-nowrap rounded-full border border-card-line bg-card py-2.5 pl-3.5 pr-[18px] text-[15px] font-semibold leading-[1.3] shadow-[var(--shadow-pop)]"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M2 12c2.5-4.5 6-6.8 10-6.8s7.5 2.3 10 6.8c-2.5 4.5-6 6.8-10 6.8S4.5 16.5 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {line.text}
          </div>
        ))}
    </div>
  );
}
