// Server features this build turns on only for a server whose Health lists them, each with the
// server release that introduced it. A gate stays only while some supported server lacks it.

export const FEATURES: Record<string, string> = { "watch-state-filters": "0.63.0" };

/** Whether the server whose Health is health lists feature name; an absent list lists none. */
export function hasFeature(health: unknown, name: string): boolean {
  const features = (health as { features?: unknown } | undefined)?.features;
  return Array.isArray(features) && features.includes(name);
}
