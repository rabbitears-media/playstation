import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { observeNear } from "./near";
import { FakeIntersectionObserver as Fake } from "./test-intersection";

const div = () => document.createElement("div");

beforeEach(() => Fake.install());
afterEach(() => vi.unstubAllGlobals());

describe("observeNear", () => {
  it("shares one observer among everything waiting on a root, one per root", () => {
    const [root, other] = [div(), div()];
    const stops = [div(), div(), div()].map((el) => observeNear(el, root, () => {}));
    observeNear(div(), other, () => {});
    observeNear(div(), null, () => {});
    expect(Fake.made.map((io) => io.options.root)).toEqual([root, other, null]);
    expect(Fake.made[0].observed.size).toBe(3);
    expect(Fake.made[0].options.rootMargin).toBe("50%");
    stops.forEach((stop) => stop());
  });

  it("calls back only for the elements that come near", () => {
    const [root, a, b] = [div(), div(), div()];
    const near: string[] = [];
    observeNear(a, root, () => near.push("a"));
    observeNear(b, root, () => near.push("b"));
    Fake.made[0].show(b);
    expect(near).toEqual(["b"]);
  });

  it("stops watching an element, and the root once none waits on it", () => {
    const [root, a, b] = [div(), div(), div()];
    const near: string[] = [];
    const stopA = observeNear(a, root, () => near.push("a"));
    const stopB = observeNear(b, root, () => near.push("b"));
    stopA();
    expect([...Fake.made[0].observed]).toEqual([b]);
    stopB();
    expect(Fake.made[0].disconnected).toBe(true);
    observeNear(a, root, () => near.push("a"));
    expect(Fake.live()).toHaveLength(1);
    expect(Fake.made).toHaveLength(2);
  });
});
