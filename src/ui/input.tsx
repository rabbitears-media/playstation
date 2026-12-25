// Routes each Action: to the newest handler a screen registered with
// useAction that takes it, else to the default: directions move focus, select
// clicks, back goes back, and the Play key does what the focused element's
// setPlayKey registered.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Action, Input } from "../platform/platform";
import { activeLayer, focusFirst, moveFocus, remember } from "./focus";

type Handler = (a: Action) => boolean | void;

const Handlers = createContext<Handler[]>([]);
const playKeys = new WeakMap<Element, () => void>();

/** Registers what the Play key does while el, or anything inside it, has focus; fn undefined clears it. */
export function setPlayKey(el: Element | null, fn: (() => void) | undefined) {
  if (!el) return;
  if (fn) playKeys.set(el, fn);
  else playKeys.delete(el);
}

/** Runs the Play key of the focused element or its nearest ancestor that has one; false when none does. */
export function pressPlayKey(): boolean {
  for (let el = document.activeElement; el; el = el.parentElement) {
    const fn = playKeys.get(el);
    if (fn) {
      fn();
      return true;
    }
  }
  return false;
}

export function InputProvider({
  input,
  back,
  children,
}: {
  input: Input;
  /** Back, when no screen took it. */
  back: () => void;
  children: ReactNode;
}) {
  const [handlers] = useState<Handler[]>(() => []);
  const backRef = useRef(back);
  useEffect(() => {
    backRef.current = back;
  });
  useEffect(() => {
    const onFocus = (e: FocusEvent) => e.target instanceof Element && remember(e.target);
    document.addEventListener("focusin", onFocus);
    const stop = input.listen((a) => {
      for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i](a) === true) return;
      switch (a) {
        case "up":
        case "down":
        case "left":
        case "right":
          moveFocus(a);
          return;
        case "select": {
          const el = document.activeElement;
          if (el instanceof HTMLElement && el !== document.body && activeLayer().contains(el))
            el.click();
          else focusFirst();
          return;
        }
        case "back":
          backRef.current();
          return;
        case "playPause":
          pressPlayKey();
          return;
      }
    });
    return () => {
      stop();
      document.removeEventListener("focusin", onFocus);
    };
  }, [input, handlers]);
  return <Handlers.Provider value={handlers}>{children}</Handlers.Provider>;
}

/** Offers every Action to fn first while the component is mounted; fn returns true to take it. */
export function useAction(fn: Handler) {
  const handlers = useContext(Handlers);
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    const h: Handler = (a) => ref.current(a);
    handlers.push(h);
    return () => {
      handlers.splice(handlers.indexOf(h), 1);
    };
  }, [handlers]);
}
