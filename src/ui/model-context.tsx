import { createContext, useContext, useSyncExternalStore } from "react";
import type { Model, State } from "../app/model";

export const ModelContext = createContext<Model | null>(null);

export function useModel(): Model {
  const m = useContext(ModelContext);
  if (!m) throw new Error("useModel outside ModelContext");
  return m;
}

/** The model's state, re-rendering on every change. */
export function useModelState(): State {
  const m = useModel();
  return useSyncExternalStore(m.subscribe, m.getState);
}
