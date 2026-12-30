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

/** What a screen does to the stack; its identity never changes, so reading it never re-renders. */
export interface NavActions {
  push(name: string, params?: Params): void;
  /** Pops the top screen; false when none is pushed. */
  pop(): boolean;
  /** Replaces the top screen, as the player does when it moves to the next episode. */
  replace(name: string, params?: Params): void;
  /** Keeps every screen from showing until the returned release is called; holds may overlap. */
  hold(): () => void;
  /** The screens pushed now, read without subscribing. */
  getStack(): Route[];
}

/** The screens pushed, and whether a hold is in place. */
export interface NavState {
  stack: Route[];
  held: boolean;
}

export type Nav = NavActions & NavState;

const ActionsContext = createContext<NavActions | null>(null);
const StateContext = createContext<NavState | null>(null);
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

/** The actions alone: reading them never re-renders on a stack or hold change. */
export function useNavActions(): NavActions {
  const a = useContext(ActionsContext);
  if (!a) throw new Error("useNavActions outside NavProvider");
  return a;
}

/** The stack and hold, re-rendering on each change. */
export function useNavState(): NavState {
  const s = useContext(StateContext);
  if (!s) throw new Error("useNavState outside NavProvider");
  return s;
}

export function useNav(): Nav {
  const actions = useNavActions();
  const state = useNavState();
  return useMemo(() => ({ ...actions, ...state }), [actions, state]);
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
  const getStack = useCallback(() => stackRef.current, []);
  const actions = useMemo(
    () => ({ push, pop, replace, hold, getStack }),
    [push, pop, replace, hold, getStack],
  );
  const state = useMemo(() => ({ stack, held }), [stack, held]);
  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
}
