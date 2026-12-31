// A TV or Movies tab's titles as tiles, newest first as the siblings' Recently added, the default
// sort; and what any tile of a title draws and does.
import type { Schemas } from "@rabbit-ears/core";
import { items, playFraction, showProgress, title, watchStates } from "@rabbit-ears/core/data";
import type { ViewerCtx } from "@rabbit-ears/core/data";
import { movieSub, showSub } from "@rabbit-ears/core/format";
import type { WatchStep } from "@rabbit-ears/core/watched";
import type { Playable } from "./play-key";
import { showStep, stateStep } from "./watch-mark";

type Item = Schemas["Item"];

/** A pushed screen and its params. */
export interface Open {
  name: "detail" | "season";
  params: Record<string, string>;
}

export interface TileData {
  id: string;
  title: string;
  line: string;
  /** Server-relative. */
  art?: string;
  step?: WatchStep;
  /** How far a play resumes, 0 to 1. */
  fraction?: number;
  /** What OK opens; none for a kind this client does not open. */
  open?: Open;
  /** What the Play key plays; none for what plays nothing. */
  play?: Playable;
  /** It plays alone, as from Search: nothing follows it. */
  alone?: boolean;
}

/** The page of a movie, show, episode or season; none of another kind. */
export function pageOf(i: { id: string; kind: string }): Open | undefined {
  if (i.kind === "season") return { name: "season", params: { id: i.id } };
  if (i.kind === "movie" || i.kind === "show" || i.kind === "episode")
    return { name: "detail", params: { id: i.id } };
  return undefined;
}

export type LibraryKind = "tv" | "movies";

/** What marks titles, by id: a show's progress, a movie's or episode's state. */
export interface Marks {
  progress?: Record<string, Schemas["ShowProgress"]>;
  states?: Record<string, Schemas["WatchState"]>;
}

/** The tab's titles, newest first. */
export const readTitles = (ctx: ViewerCtx, kind: LibraryKind) =>
  items(ctx.api, { kind: kind === "tv" ? "show" : "movie", sort: "added" });

/**
 * The watch states of the profile, or only query's where the server filters them; a server that
 * doesn't answers every one, which marks by id all the same.
 */
export const readStates = async (ctx: ViewerCtx, query?: Parameters<typeof watchStates>[1]) =>
  Object.fromEntries(await watchStates(ctx, query));

/** The profile's progress through every show it sees, or through showIds where the server filters. */
export const readProgress = async (ctx: ViewerCtx, showIds?: string[]) =>
  Object.fromEntries(await showProgress(ctx, { showIds }));

/** A title's step and fraction: a show's by its progress, anything else's by its state. */
export function markerFor({ progress, states }: Marks) {
  const ws = states && new Map(Object.entries(states));
  return (i: Item): Pick<TileData, "step" | "fraction"> => ({
    step:
      i.kind === "show"
        ? showStep(progress?.[i.id])
        : stateStep(states?.[i.id], (i.metadata?.runtimeMinutes ?? 0) * 60_000),
    fraction: ws && playFraction(i, ws),
  });
}

/** The tab's titles as tiles, marked: a show by its progress, a movie by its state. */
export function libraryTiles(titles: Item[], marks: Marks): TileData[] {
  const marked = markerFor(marks);
  const { progress } = marks;
  return titles.map((i) => {
    const tv = i.kind === "show";
    return {
      id: i.id,
      title: title(i),
      line: tv ? showSub(i, progress?.[i.id]?.seasons) : movieSub(i),
      art: i.posterUrl,
      ...marked(i),
      open: pageOf(i),
      play: { id: i.id, kind: i.kind },
    };
  });
}
