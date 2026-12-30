// The screens pushed over the tabs, newest last. Back pops one and puts focus
// back where it was when that screen was pushed.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { focusFirst } from "./focus";

export type Params = Record<string, string>;

export interface Route {
  name: string;
  params: Params;
}

export interface Nav {
  stack: Route[];
  push(name: string, params?: Params): void;
  /** Pops the top screen; false when none is pushed. */
  pop(): boolean;
  /** Replaces the top screen, as the player does when it moves to the next episode. */
  replace(name: string, params?: Params): void;
  /** Keeps every screen from showing until the returned release is called; holds may overlap. */
  hold(): () => void;
  /** A hold is in place. */
  held: boolean;
}

const NavContext = createContext<Nav | null>(null);
const ShownContext = createContext(true);

/** Provides whether the screens inside show. */
export const Shown = ShownContext.Provider;

/**
 * False while the screen is covered or held: its queries wait, so focus, reconnecting and
 * invalidation read nothing for it, and read once what went stale as it shows again.
 */
export function useShown(): boolean {
  return useContext(ShownContext);
}

export function useNav(): Nav {
  const n = useContext(NavContext);
  if (!n) throw new Error("useNav outside NavProvider");
  return n;
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([]);
  // The element focused when each screen was pushed, to return to on its pop.
  const origins = useRef<(Element | null)[]>([]);
  const push = useCallback((name: string, params: Params = {}) => {
    origins.current.push(document.activeElement);
    setStack((s) => [...s, { name, params }]);
  }, []);
  const replace = useCallback((name: string, params: Params = {}) => {
    setStack((s) => [...s.slice(0, -1), { name, params }]);
  }, []);
  const stackRef = useRef(stack);
  useEffect(() => {
    stackRef.current = stack;
  });
  // Set by pop, taken once the screen below shows again: focus must be back before the screens'
  // own effects run, or the shell's focuses the first tab, which switches to Home.
  const refocus = useRef<Element | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (refocus.current === undefined) return;
    const origin = refocus.current;
    refocus.current = undefined;
    if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    else focusFirst();
  }, [stack]);
  const pop = useCallback(() => {
    if (!stackRef.current.length) return false;
    refocus.current = origins.current.pop();
    setStack((s) => s.slice(0, -1));
    return true;
  }, []);
  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => {
    setHolds((n) => n + 1);
    return () => setHolds((n) => n - 1);
  }, []);
  const held = holds > 0;
  const nav = useMemo(
    () => ({ stack, push, pop, replace, hold, held }),
    [stack, push, pop, replace, hold, held],
  );
  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>;
}
