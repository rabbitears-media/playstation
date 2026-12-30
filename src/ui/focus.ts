// D-pad focus over the DOM. A direction moves real focus to the nearest
// [data-focusable] that way within the top layer ([data-layer], the last one
// shown). A [data-section] entered from outside hands focus to the child last
// focused in it, so a row keeps its place.
export const FOCUSABLE = "[data-focusable]:not([disabled])";

export type Direction = "up" | "down" | "left" | "right";

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// A sliver of overlap still counts as lying that way.
const SLACK = 2;

/**
 * How far b lies from a in dir, lower nearer, or undefined when it does not lie that way. Distance
 * across the direction weighs four times distance along it, so a tile in line beats a nearer one
 * off to the side.
 */
export function score(a: Box, b: Box, dir: Direction): number | undefined {
  const horizontal = dir === "left" || dir === "right";
  const along =
    dir === "right"
      ? b.left - a.right
      : dir === "left"
        ? a.left - b.right
        : dir === "down"
          ? b.top - a.bottom
          : a.top - b.bottom;
  if (along < -SLACK) return undefined;
  const [lo1, hi1, lo2, hi2] = horizontal
    ? [a.top, a.bottom, b.top, b.bottom]
    : [a.left, a.right, b.left, b.right];
  const gap = Math.max(0, lo2 - hi1, lo1 - hi2);
  const centers = Math.abs((lo1 + hi1) / 2 - (lo2 + hi2) / 2);
  return Math.max(0, along) + gap * 4 + centers * 0.1;
}

const hasArea = (r: DOMRect) => r.width > 0 && r.height > 0;
const shown = (el: Element) => hasArea(el.getBoundingClientRect());

/** The layer focus moves within: the last [data-layer] shown, else the document's body. */
export function activeLayer(doc: Document = document): Element {
  const layers = [...doc.querySelectorAll("[data-layer]")].filter(shown);
  return layers[layers.length - 1] ?? doc.body;
}

const remembered = new WeakMap<Element, HTMLElement>();

const sections = (el: Element) => {
  const out: Element[] = [];
  for (
    let s = el.closest("[data-section]");
    s;
    s = s.parentElement?.closest("[data-section]") ?? null
  )
    out.push(s);
  return out;
};

/** Notes el as its sections' last focused child; the app calls it on every focusin. */
export function remember(el: Element) {
  if (!(el instanceof HTMLElement) || !el.matches(FOCUSABLE)) return;
  for (const s of sections(el)) remembered.set(s, el);
}

function focus(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

/** Focuses the layer's [data-autofocus], else its first focusable shown; false when it has none. */
export function focusFirst(layer: Element = activeLayer()): boolean {
  const all = [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
  const el = all.find((e) => e.hasAttribute("data-autofocus")) ?? all[0];
  if (!el) return false;
  focus(el);
  return true;
}

/** Moves focus one step in dir; false when nothing lies that way. */
export function moveFocus(dir: Direction, doc: Document = document): boolean {
  const layer = activeLayer(doc);
  const current = doc.activeElement;
  if (!(current instanceof HTMLElement) || !layer.contains(current) || !current.matches(FOCUSABLE))
    return focusFirst(layer);
  const from = current.getBoundingClientRect();
  let best: HTMLElement | undefined;
  let bestScore = Infinity;
  for (const el of layer.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el === current) continue;
    const box = el.getBoundingClientRect();
    const s = hasArea(box) ? score(from, box, dir) : undefined;
    if (s !== undefined && s < bestScore) [best, bestScore] = [el, s];
  }
  if (!best) return false;
  // The outermost section that holds the target and not where focus is: the one entered.
  const entered = sections(best)
    .filter((s) => !s.contains(current))
    .pop();
  const back = entered && remembered.get(entered);
  focus(back && back.isConnected && shown(back) ? back : best);
  return true;
}
