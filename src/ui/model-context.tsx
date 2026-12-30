import { createContext, useContext, useSyncExternalStore } from "react";
import type { Model, State } from "../app/model";

export const ModelContext = createContext<Model | null>(null);

export function useModel(): Model {
  const m = useContext(ModelContext);
  if (!m) throw new Error("useModel outside ModelContext");
  return m;
}

/** What select reads of the model's state, re-rendering only when it changes: a primitive or a part of the state. */
export function useModelSelector<T>(select: (s: State) => T): T {
  const m = useModel();
  return useSyncExternalStore(m.subscribe, () => select(m.getState()));
}

/** The model's state, re-rendering on every change. */
export function useModelState(): State {
  const m = useModel();
  return useSyncExternalStore(m.subscribe, m.getState);
}
