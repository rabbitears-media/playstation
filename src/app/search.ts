// Search: the server's matches for the typed text among the kinds this client opens, movies then
// TV (episodes, then shows), each marked by the profile's watching. Whatever plays from Search
// plays alone, and so does Play on a page opened from it.
import { ok, type Schemas } from "@rabbit-ears/core";
import { title, type ViewerCtx } from "@rabbit-ears/core/data";
import { episodeSubOut, movieSub, showSub } from "@rabbit-ears/core/format";
import { stepsOf, type WatchStep } from "@rabbit-ears/core/watched";
import { pageOf, type TileData } from "./library";

type Item = Schemas["Item"];

const LIMIT = 20;
const QUERY_MAX = 200;
export const UNAVAILABLE = "Search isn’t available right now.";

export interface SearchSection {
  key: "movies" | "tv";
  title: string;
  tiles: TileData[];
}

/** The page a hit opens, with alone passed on for its Play. */
const hitPage = (i: Item) => {
  const page = pageOf(i);
  return page && { ...page, params: { ...page.params, alone: "1" } };
};

export function searchSections(r: Schemas["SearchResult"], step: (i: Item) => WatchStep) {
  const tile = (i: Item): TileData => ({
    id: i.id,
    title: title(i),
    line:
      i.kind === "episode"
        ? episodeSubOut(i, i.showTitle)
        : i.kind === "show"
          ? showSub(i)
          : movieSub(i),
    art: i.posterUrl,
    step: step(i),
    open: hitPage(i),
    play: { id: i.id, kind: i.kind },
    alone: true,
  });
  const sections: SearchSection[] = [
    { key: "movies", title: "Movies", tiles: r.movies.map(tile) },
    { key: "tv", title: "TV", tiles: [...r.episodes, ...r.shows].map(tile) },
  ];
  return sections.filter((s) => s.tiles.length);
}

/** The matches for the typed text q, trimmed; none for empty text. */
export async function search(ctx: ViewerCtx, q: string): Promise<SearchSection[]> {
  const text = q.trim().slice(0, QUERY_MAX);
  if (!text) return [];
  const r = await ok(ctx.api.GET("/search", { params: { query: { q: text, limit: LIMIT } } }));
  const found = [...r.movies, ...r.episodes, ...r.shows];
  const step = found.length ? await stepsOf(ctx, found) : () => 0;
  return searchSections(r, step);
}
