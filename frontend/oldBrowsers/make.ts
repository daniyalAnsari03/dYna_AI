import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { transform as lowerCss } from "lightningcss";
import postcss, { type AtRule, type ChildNode, type Container, type Declaration, type Root, type Rule } from "postcss";
import { FOLDER, LAST_OLD, LOWEST } from "./versions";

/**
 * The same pages for phones whose browser part (Android System WebView) is old.
 *
 * After the build every CSS and JavaScript file gets a second version under `public/old-browsers`. `oldBrowserRewrites`
 * hands it out under the same address, only to browsers of these versions. Newer ones keep getting the first files,
 * and neither the pages nor those files change by one byte.
 */
export { FOLDER, LAST_OLD, LOWEST };

const upTo = (last: number, first = 0) => Array.from({ length: last - first + 1 }, (_, i) => first + i).join("|");
const browser = (versions: string) => [{ type: "header" as const, key: "user-agent", value: `.*Chrome/(?:${versions})\\..*` }];
export const oldBrowserRewrites = [
  { source: "/_next/static/:path(.*\\.(?:css|js))", has: browser(upTo(LAST_OLD, LOWEST)), destination: `/${FOLDER}/static/:path` },
  { source: "/_next/static/:path(.*\\.js)", has: browser(upTo(LOWEST - 1)), destination: `/${FOLDER}/please-update.js` },
];

/* ---------- selectors ---------- */

/** The end of the bracket that opens at `at`. */
function closing(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === "\\") i += 1;
    else if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && (depth -= 1) === 0) return i;
  }
  throw new Error(`no end of the bracket: ${text}`);
}
export function parts(text: string, by = ","): string[] {
  const out: string[] = [];
  let from = 0, round = 0, square = 0;
  for (let i = 0; i < text.length; i += 1) {
    const sign = text[i];
    if (sign === "\\") i += 1;
    else if (sign === "(") round += 1;
    else if (sign === ")") round -= 1;
    else if (sign === "[") square += 1;
    else if (sign === "]") square -= 1;
    else if (sign === by && round === 0 && square === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  return [...out, text.slice(from).trim()];
}
/** Where a `:name(` stands that is not a part of an escaped class name. */
function find(text: string, name: string): number {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) if (text[at - 1] !== "\\") return at;
  return -1;
}
/** Where the compound ends or starts that reaches to `at`: after the last space, >, + or ~ outside of brackets. */
function compoundStart(text: string, at: number): number {
  let from = 0, depth = 0;
  for (let i = 0; i < at; i += 1) {
    const sign = text[i]!;
    if (sign === "\\") i += 1;
    else if (sign === "(" || sign === "[") depth += 1;
    else if (sign === ")" || sign === "]") depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(sign)) from = i + 1;
  }
  return from;
}

export class Has {
  readonly inner: string[] = [];
  mark(selector: string): string {
    if (!this.inner.includes(selector)) this.inner.push(selector);
    return `[data-old-has~="${this.inner.indexOf(selector)}"]`;
  }
}

/** One selector without :is, :where, :has and lists in :not, which these browsers do not know. */
export function plain(selector: string, has: Has): string[] {
  for (const name of [":is(", ":where("]) {
    const at = find(selector, name);
    if (at === -1) continue;
    const end = closing(selector, at + name.length - 1);
    const from = compoundStart(selector, at);
    const [ahead, own, rest] = [selector.slice(0, from), selector.slice(from, at), selector.slice(end + 1)];
    return parts(selector.slice(at + name.length, end)).flatMap((option) => {
      let made: string;
      // ".x:is(.group:hover *)" is a .x inside of it
      if (own !== "" && option.endsWith(" *")) made = `${ahead}${option.slice(0, -1)}${own}${rest}`;
      // the name of a tag stands in front of the classes
      else if (/^[a-z]/i.test(option)) made = `${ahead}${option.replace(/^[a-z0-9-]+/i, (tag) => `${tag}${own}`)}${rest}`;
      else made = `${ahead}${own}${option}${rest}`;
      return plain(made, has);
    });
  }
  const not = find(selector, ":not(");
  for (let at = not; at !== -1; ) {
    const end = closing(selector, at + 4);
    const list = parts(selector.slice(at + 5, end));
    if (list.length > 1) return plain(selector.slice(0, at) + list.map((one) => `:not(${one})`).join("") + selector.slice(end + 1), has);
    const next = find(selector.slice(end), ":not(");
    at = next === -1 ? -1 : end + next;
  }
  const at = find(selector, ":has(");
  if (at === -1) return [selector];
  const end = closing(selector, at + 4);
  return parts(selector.slice(at + 5, end)).flatMap((inner) => plain(selector.slice(0, at) + has.mark(inner) + selector.slice(end + 1), has));
}

/** Makes a selector stronger without choosing anything else: the place of the cascade layer. */
export function stronger(selector: string, times: number): string {
  if (times === 0) return selector;
  const from = compoundStart(selector, selector.length);
  let at = selector.length;
  for (let i = from; i < selector.length; i += 1) {
    if (selector[i] === "\\") i += 1;
    else if (selector[i] === "(") i = closing(selector, i);
    else if (selector.startsWith("::", i) || /^:(?:before|after|first-letter|first-line)\b/.test(selector.slice(i))) {
      at = i;
      break;
    }
  }
  const head = selector.slice(0, at);
  return `${head === "" || /[\s>+~]$/.test(head) ? `${head}*` : head}${":not(#\\#)".repeat(times)}${selector.slice(at)}`;
}

/* ---------- one stylesheet ---------- */

// later is stronger; what stands in no layer beats them all. "space-y" and the like lose against every other utility
const LEVEL: Record<string, number> = { properties: 0, theme: 0, base: 0, components: 1, utilities: 3 };
const LOOSE = 4;
export type Found = { has: Has; /** selectors of the elements that others are measured by */ containers: Set<string>; /** widths under which a rule counts */ widths: Set<number> };
export const found = (): Found => ({ has: new Has(), containers: new Set(), widths: new Set() });

const inKeyframes = (rule: Rule) => rule.parent?.type === "atrule" && /keyframes$/i.test((rule.parent as AtRule).name);

function flatten(node: Container, level: number, found: Found): void {
  for (const child of [...(node.nodes ?? [])] as ChildNode[]) {
    if (child.type === "atrule") {
      if (child.name === "layer") {
        if (child.nodes === undefined) {
          child.remove();
          continue;
        }
        const own = LEVEL[child.params.trim()];
        if (own === undefined) throw new Error(`old browsers: the layer "${child.params}" has no place yet`);
        flatten(child, own, found);
        child.replaceWith(child.nodes);
      } else if (child.name === "supports" && child.params.includes("-moz-orient")) {
        // the start values of Tailwind for browsers without @property
        flatten(child, level, found);
        child.replaceWith(child.nodes ?? []);
      } else if (child.name === "container") {
        const width = /^\S+ not \(min-width: ?([\d.]+)px\)$/.exec(child.params)?.[1];
        if (width === undefined) throw new Error(`old browsers: this container rule is new: ${child.params}`);
        found.widths.add(Number(width));
        child.walkRules((rule) => void (rule.selectors = rule.selectors.map((one) => `[data-old-under~="${width}"] ${one}`)));
        flatten(child, level, found);
        child.replaceWith(child.nodes ?? []);
      } else if (!/keyframes$/i.test(child.name)) flatten(child, level, found);
    } else if (child.type === "rule" && !inKeyframes(child)) rule(child, level, found);
  }
}

function rule(node: Rule, level: number, found: Found): void {
  if (node.nodes.some((one) => one.type === "decl" && (one.prop === "container" || one.prop === "container-type"))) for (const one of node.selectors) found.containers.add(one);
  const loose = node.selector.startsWith(":where(") && level === LEVEL.utilities;
  const own = loose ? level - 1 : level;
  const selectors = parts(node.selector).flatMap((one) => plain(one, found.has));
  const strong = node.nodes.filter((one): one is Declaration => one.type === "decl" && one.important === true);
  // with !important the layers count the other way round
  if (strong.length > 0) {
    const first = node.clone({ nodes: [] });
    for (const one of strong) first.append(one);
    first.selector = selectors.map((one) => stronger(one, LOOSE - own)).join(",");
    node.after(first);
  }
  if (node.nodes.length === 0) return void node.remove();
  // a button between two sides stays as small as its words; its own width, if it has one, still wins
  const width = own > 0 ? between(node) : null;
  const buttons = width === null ? [] : selectors.filter((one) => one.startsWith(".") && !/[ >+~]|:(before|after)/.test(one));
  if (buttons.length > 0) node.before(postcss.rule({ selector: buttons.map((one) => stronger(`button${one}`, own - 1)).join(","), nodes: [postcss.decl({ prop: "width", value: width! })] }));
  // one name that a browser does not know would take the whole list with it
  const special = selectors.filter((one) => one.includes(":focus-visible"));
  const rest = selectors.filter((one) => !special.includes(one));
  if (special.length > 0 && rest.length > 0) node.after(node.clone({ selector: special.map((one) => stronger(one, own)).join(",") }));
  node.selector = (rest.length > 0 ? rest : special).map((one) => stronger(one, own)).join(",");
}

/** The width that is left between the two sides, when a rule sets both. */
function between(node: Rule): string | null {
  const at: Record<string, string> = {};
  for (const one of node.nodes) {
    if (one.type !== "decl") continue;
    if (one.prop === "width") return null;
    if (one.prop !== "inset" && !/^(left|right|inset-inline(-start|-end)?)$/.test(one.prop)) continue;
    const named = sides(one.prop) ?? [one.prop];
    named.forEach((side, place) => { at[side] = share(words(one.value), named.length, place); });
  }
  if (at.left === undefined || at.right === undefined || at.left === "auto" || at.right === "auto") return null;
  const size = (value: string) => (value === "0" ? "0px" : value);
  return `calc(100% - ${size(at.left)} - ${size(at.right)})`;
}

const MOVES: Record<string, (value: string) => string> = {
  translate: (value) => `translate(${words(value).join(",")})`,
  rotate: (value) => `rotate(${value})`,
  scale: (value) => `scale(${words(value).join(",")})`,
};
/** Sides by the direction of the text, and all four in one: known from 87 on. The pages are written from left to right. */
function sides(prop: string): string[] | null {
  if (prop === "inset") return ["top", "right", "bottom", "left"];
  const [, name = "", axis = "", end = "", kind = ""] = /^(inset|padding|margin|border)-(inline|block)(-start|-end)?(-width|-style|-color)?$/.exec(prop) ?? [];
  if (name === "") return null;
  const both = axis === "inline" ? ["left", "right"] : ["top", "bottom"];
  const chosen = end === "" ? both : [both[end === "-start" ? 0 : 1]!];
  return chosen.map((side) => (name === "inset" ? side : `${name}-${side}${kind}`));
}
const words = (value: string) => parts(value.trim(), " ").filter((word) => word !== "");
/** "a b" for two sides, "a b c" for four, as CSS counts them */
const share = (value: string[], count: number, at: number) => (count === 4 ? (value[at] ?? value[at - 2] ?? value[0]) : (value[at] ?? value[0]))!;

const MOVED = "var(--old-translate,) var(--old-rotate,) var(--old-scale,)";

function values(root: Root): void {
  let moved = false;
  root.walkDecls((one) => {
    one.value = one.value
      .replace(/([\d.]+)(?:d|s|l)vh\b/g, "$1vh")
      .replace(/([\d.]+)cq([wh])\b/g, (_, count: string, side: string) => `${count}*var(--old-cq${side},1v${side})`);
    // an own property is no sum by itself
    if (one.prop.startsWith("--") && /^[^(]*\*var\(--old-cq/.test(one.value)) one.value = `calc(${one.value})`;
    const move = MOVES[one.prop];
    const named = sides(one.prop);
    if (named !== null) {
      // "border-inline: 1px solid red" is one value for each side, not one word for each
      const value = /^border-(?:inline|block)(?:-start|-end)?$/.test(one.prop) ? [one.value] : words(one.value);
      named.forEach((prop, at) => one.cloneBefore({ prop, value: share(value, named.length, at) }));
      one.remove();
    } else if (move !== undefined) {
      moved = true;
      one.cloneBefore({ prop: `--old-${one.prop}`, value: one.value === "none" ? " " : move(one.value) });
      one.replaceWith({ prop: "transform", value: MOVED, important: one.important });
    } else if (/^overflow/.test(one.prop) && one.value === "clip") one.cloneBefore({ value: "hidden" });
    else if (one.prop === "transition-property") one.value = one.value.replace(/\btranslate\b|\bscale\b|\brotate\b/g, "transform");
  });
  // what one element is moved by is not for the ones inside
  if (moved) root.prepend(postcss.parse("*,::before,::after{--old-translate:initial;--old-rotate:initial;--old-scale:initial}"));
}

const DRAWING = readFileSync(join(import.meta.dirname, "drawing.css"), "utf8").replace("(width < 64rem)", "not all and (min-width: 64rem)");
export function oldCss(css: string, found: Found): string {
  const root = postcss.parse(css.includes(".m-sheet{") || css.includes(".m-sheet {") ? css + DRAWING : css);
  flatten(root, LOOSE, found);
  values(root);
  const { code } = lowerCss({ filename: "old.css", code: Buffer.from(root.toString()), minify: true, targets: { chrome: LOWEST << 16 } });
  // an empty second value counts only with a space in it
  return code.toString().replace(/(var\(--[\w-]+),\)/g, "$1, )");
}

/* ---------- scripts ---------- */

/** What the pages use and these browsers do not have, and the two things of the CSS that only a script can tell. */
export const helpers = ({ has, containers, widths }: Found): string => `(function(w,d){
function add(o,n,f){if(!(n in o))Object.defineProperty(o,n,{value:f,writable:true,configurable:true})}
function at(i){i=Math.trunc(i)||0;if(i<0)i+=this.length;return this[i]}
var A=Array.prototype;
add(A,"at",at);add(String.prototype,"at",function(i){return at.call(String(this),i)});add(Object.getPrototypeOf(Int8Array.prototype),"at",at);
add(A,"findLastIndex",function(f,t){for(var i=this.length-1;i>=0;i--)if(f.call(t,this[i],i,this))return i;return -1});
add(A,"findLast",function(f,t){var i=this.findLastIndex(f,t);return i<0?undefined:this[i]});
add(A,"toReversed",function(){return this.slice().reverse()});add(A,"toSorted",function(f){return this.slice().sort(f)});
add(A,"toSpliced",function(){var c=this.slice();A.splice.apply(c,arguments);return c});add(A,"with",function(i,v){var c=this.slice();c[i<0?i+c.length:i]=v;return c});
add(String.prototype,"replaceAll",function(a,b){if(a instanceof RegExp)return this.replace(a,b);return this.replace(new RegExp(String(a).replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"g"),b)});
add(Object,"hasOwn",function(o,k){return Object.prototype.hasOwnProperty.call(o,k)});
add(Object,"groupBy",function(l,f){var o=Object.create(null),i=0;Array.from(l).forEach(function(v){var k=f(v,i++);(o[k]=o[k]||[]).push(v)});return o});
add(Promise,"any",function(l){return new Promise(function(y,n){var e=[],c=0;l=Array.from(l);if(!l.length)n(new Error("All promises were rejected"));l.forEach(function(p,i){Promise.resolve(p).then(y,function(r){e[i]=r;if(++c===l.length){var x=new Error("All promises were rejected");x.errors=e;n(x)}})})})});
add(Promise,"withResolvers",function(){var r={};r.promise=new Promise(function(a,b){r.resolve=a;r.reject=b});return r});
if(w.crypto&&!crypto.randomUUID)crypto.randomUUID=function(){var b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;var h=Array.from(b,function(x){return(x+256).toString(16).slice(1)}).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)};
if(!w.structuredClone)w.structuredClone=function c(v,m){m=m instanceof Map?m:new Map;if(v===null||typeof v!=="object")return v;if(m.has(v))return m.get(v);var o;if(v instanceof Date)return new Date(v.getTime());if(v instanceof RegExp)return new RegExp(v.source,v.flags);if(v instanceof ArrayBuffer)return v.slice(0);if(ArrayBuffer.isView(v))return v.slice?v.slice():new DataView(v.buffer.slice(0));if(v instanceof Map){o=new Map;m.set(v,o);v.forEach(function(x,k){o.set(c(k,m),c(x,m))});return o}if(v instanceof Set){o=new Set;m.set(v,o);v.forEach(function(x){o.add(c(x,m))});return o}o=Array.isArray(v)?[]:{};m.set(v,o);Object.keys(v).forEach(function(k){o[k]=c(v[k],m)});return o};
if(w.AbortSignal){if(!AbortSignal.timeout)AbortSignal.timeout=function(t){var c=new AbortController;setTimeout(function(){c.abort(new DOMException("signal timed out","TimeoutError"))},t);return c.signal};
if(!AbortSignal.any)AbortSignal.any=function(l){var c=new AbortController;Array.from(l).forEach(function(s){if(s.aborted)c.abort(s.reason);else s.addEventListener("abort",function(){c.abort(s.reason)},{once:true})});return c.signal};
if(!AbortSignal.prototype.throwIfAborted)AbortSignal.prototype.throwIfAborted=function(){if(this.aborted)throw this.reason||new DOMException("signal is aborted without reason","AbortError")}}
var HAS=${JSON.stringify(has.inner)},BOX=${JSON.stringify([...containers].join(","))},WIDTHS=${JSON.stringify([...widths].sort((a, b) => a - b))};
var marked=[],waiting=0,seen=new WeakSet;
function put(e,n,v){if(e.getAttribute(n)!==v){if(v)e.setAttribute(n,v);else e.removeAttribute(n)}}
function measure(e){var s=getComputedStyle(e),x=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),y=e.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom);
e.style.setProperty("--old-cqw",x/100+"px");e.style.setProperty("--old-cqh",y/100+"px");put(e,"data-old-under",WIDTHS.filter(function(n){return x<n}).join(" "))}
var size=w.ResizeObserver?new ResizeObserver(function(l){l.forEach(function(i){measure(i.target)})}):null;
function look(){waiting=0;
if(size&&BOX)d.querySelectorAll(BOX).forEach(function(e){if(!seen.has(e)){seen.add(e);measure(e);size.observe(e)}});
{var now=new Map;HAS.forEach(function(q,n){var child=q[0]===">";d.querySelectorAll(child?q.slice(1):q).forEach(function(e){for(var p=e.parentElement;p;p=child?null:p.parentElement){var s=now.get(p);if(!s)now.set(p,s=new Set);s.add(n)}})});
marked.forEach(function(e){if(!now.has(e))put(e,"data-old-has","")});marked=Array.from(now.keys());marked.forEach(function(e){put(e,"data-old-has",Array.from(now.get(e)).join(" "))})}}
function start(){look();new MutationObserver(function(){if(!waiting)waiting=requestAnimationFrame(look)}).observe(d.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]})}
if(d.readyState==="loading")d.addEventListener("DOMContentLoaded",start);else start()
})(window,document);
`;

/** What the scripts say in CSS: sizes on an element, questions about the width of the screen, and a name with its old spelling. */
export const inScript = (code: string) => code
  // names of classes have no space behind the unit, they stay as they are
  .replace(/([\d.]+)cq([wh])(?= [-+*/])/g, "$1*var(--old-cq$2,1v$2)")
  .replace(/\((width|height) *>= *([\d.]+[a-z]+)\)/g, "(min-$1: $2)")
  .replace(/(["'`])\((width|height) *< *([\d.]+[a-z]+)\)\1/g, "$1not all and (min-$2: $3)$1")
  .replace(/\bmaskImage:/g, "WebkitMaskImage:");

type Lower = (code: string, options: object) => Promise<{ code: string }>;

/** Shown in place of the page where even the second version cannot work. For browsers of any age. */
export const PLEASE_UPDATE = readFileSync(join(import.meta.dirname, "pleaseUpdate.js"), "utf8");

export async function writeOldBrowsers({ projectDir, distDir }: { projectDir: string; distDir: string }): Promise<void> {
  const from = join(distDir, "static"), to = join(projectDir, "public", FOLDER);
  rmSync(to, { recursive: true, force: true });
  const names = readdirSync(from, { recursive: true, encoding: "utf8" });
  // each file starts with its own mark, so that a page can tell whether the phone keeps the right one (keep.ts)
  const marks: Record<string, string> = {};
  const save = (name: string, made: string) => {
    const mark = `/*dyna ${createHash("sha256").update(made).digest("hex").slice(0, 16)}*/`;
    const text = mark + made;
    marks[name.replaceAll("\\", "/")] = mark;
    mkdirSync(dirname(join(to, "static", name)), { recursive: true });
    writeFileSync(join(to, "static", name), text);
  };
  const seen = found();
  for (const name of names.filter((one) => one.endsWith(".css"))) save(name, oldCss(readFileSync(join(from, name), "utf8"), seen));
  // the compiler of Next itself, so that nothing new has to be installed
  const { transform } = (await import("next/dist/build/swc/index.js" as string)) as { transform: Lower };
  const first = helpers(seen);
  let starts = 0;
  for (const name of names.filter((one) => one.endsWith(".js"))) {
    const { code } = await transform(inScript(readFileSync(join(from, name), "utf8")), {
      isModule: false, sourceMaps: false, env: { targets: `chrome ${LOWEST}` }, jsc: { parser: { syntax: "ecmascript" }, externalHelpers: false }, minify: false,
    });
    // this file runs before every other one
    const start = /(?:^|[\\/])turbopack-[^\\/]*\.js$/.test(name);
    if (start) starts += 1;
    save(name, start ? first + code : code);
  }
  if (starts === 0) throw new Error("old browsers: the first script of the pages was not found");
  if (!existsSync(to)) throw new Error("old browsers: nothing was written");
  writeFileSync(join(to, "please-update.js"), PLEASE_UPDATE);
  writeFileSync(join(to, "list.json"), JSON.stringify({ id: createHash("sha256").update(JSON.stringify(marks)).digest("hex").slice(0, 16), files: marks }));
}
