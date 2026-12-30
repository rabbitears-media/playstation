// Waiting for an element to come near its scroll root's view. One IntersectionObserver serves every
// element waiting on the same root.
const MARGIN = "50%";

interface Watch {
  io: IntersectionObserver;
  waiting: Map<Element, () => void>;
}

const watches = new Map<Element | null, Watch>();

function watchOf(root: Element | null): Watch {
  let w = watches.get(root);
  if (!w) {
    const waiting = new Map<Element, () => void>();
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && waiting.get(e.target)?.()),
      { root, rootMargin: MARGIN },
    );
    w = { io, waiting };
    watches.set(root, w);
  }
  return w;
}

/**
 * Calls onNear when el is within half the root's size of the root's view, the window's for a null
 * root. Returns the stop, which the caller makes once it has been near or is unmounted.
 */
export function observeNear(el: Element, root: Element | null, onNear: () => void): () => void {
  const w = watchOf(root);
  w.waiting.set(el, onNear);
  w.io.observe(el);
  return () => {
    w.waiting.delete(el);
    w.io.unobserve(el);
    if (!w.waiting.size) {
      w.io.disconnect();
      if (watches.get(root) === w) watches.delete(root);
    }
  };
}
