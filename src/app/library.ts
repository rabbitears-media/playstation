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

export interface Library {
  titles: Item[];
  progress?: Map<string, Schemas["ShowProgress"]>;
  states?: Map<string, Schemas["WatchState"]>;
}

/** The tab's titles, newest first, with what marks them: a show's progress, a movie's state. */
export async function readLibrary(ctx: ViewerCtx, kind: LibraryKind): Promise<Library> {
  const tv = kind === "tv";
  const [titles, progress, states] = await Promise.all([
    items(ctx.api, { kind: tv ? "show" : "movie", sort: "added" }),
    tv ? showProgress(ctx) : undefined,
    tv ? undefined : watchStates(ctx),
  ]);
  return { titles, progress, states };
}

export function libraryTiles({ titles, progress, states }: Library): TileData[] {
  return titles.map((i) => {
    const tv = i.kind === "show";
    return {
      id: i.id,
      title: title(i),
      line: tv ? showSub(i, progress?.get(i.id)?.seasons) : movieSub(i),
      art: i.posterUrl,
      step: tv
        ? showStep(progress?.get(i.id))
        : stateStep(states?.get(i.id), (i.metadata?.runtimeMinutes ?? 0) * 60_000),
      fraction: states && playFraction(i, states),
      open: pageOf(i),
      play: { id: i.id, kind: i.kind },
    };
  });
}
