// For tests: an IntersectionObserver that reports only when told, and the ones made.
import { vi } from "vitest";

export class FakeIntersectionObserver {
  static made: FakeIntersectionObserver[] = [];
  observed = new Set<Element>();
  disconnected = false;

  constructor(
    private report: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {},
  ) {
    FakeIntersectionObserver.made.push(this);
  }

  observe = (el: Element) => void this.observed.add(el);
  unobserve = (el: Element) => void this.observed.delete(el);
  disconnect = () => {
    this.observed.clear();
    this.disconnected = true;
  };

  /** Reports els as in view. */
  show(...els: Element[]) {
    this.report(
      els.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry),
      this as unknown as IntersectionObserver,
    );
  }

  /** The observers made and not disconnected. */
  static live = () => FakeIntersectionObserver.made.filter((io) => !io.disconnected);

  /** Makes it the page's IntersectionObserver, with none made yet; unstub with vi.unstubAllGlobals. */
  static install() {
    FakeIntersectionObserver.made = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  }
}
