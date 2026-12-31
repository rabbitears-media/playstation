// A movie's, episode's, show's or season's page: what it shows and what its Play/Resume plays,
// the same as the Play key on its tile (play-key.ts).
import type { Schemas } from "@rabbit-ears/core";
import {
  episodesOf,
  findItem,
  oneShowProgress,
  playTarget,
  seasonStep,
  showSeasons,
  title,
  watchState,
  watchStates,
  type ViewerCtx,
} from "@rabbit-ears/core/data";
import { seasonSub } from "@rabbit-ears/core/format";
import type { TileData } from "./library";
import { containerFrom, playerParams, resumeOrStart, type PlayIntent } from "./play-key";

type Item = Schemas["Item"];
type WatchState = Schemas["WatchState"];

export type Page =
  | { kind: "title"; item: Item; state?: WatchState; show?: Item; season?: Item }
  | {
      kind: "show";
      item: Item;
      progress: Schemas["ShowProgress"];
      seasons: Item[];
      /** The episode Play plays, with its state. */
      next?: Item;
      state?: WatchState;
    };

export interface SeasonPage {
  item: Item;
  show?: Item;
  episodes: Item[];
  states: Record<string, WatchState>;
}

/** The episodes of a season the profile may see. */
const seasonEpisodes = (p: Schemas["ShowProgress"], seasonId: string) =>
  p.seasonProgress?.find((s) => s.seasonId === seasonId)?.episodes ?? 0;

/** The page of a movie, episode or show; undefined for one the profile cannot see or of another kind. */
export async function readDetail(ctx: ViewerCtx, id: string): Promise<Page | undefined> {
  const item = await findItem(ctx, id);
  if (item?.kind === "movie") return { kind: "title", item, state: await watchState(ctx, id) };
  if (item?.kind === "episode") {
    const [state, season, show] = await Promise.all([
      watchState(ctx, id),
      item.parentId ? findItem(ctx, item.parentId) : undefined,
      item.showId ? findItem(ctx, item.showId) : undefined,
    ]);
    return { kind: "title", item, state, season, show };
  }
  if (item?.kind === "show") {
    const [seasons, progress] = await Promise.all([showSeasons(ctx, id), oneShowProgress(ctx, id)]);
    // Only Play's episode is read: the one the progress names, else, every episode watched, the
    // first of the first season with episodes to see.
    const first = seasons.find((s) => seasonEpisodes(progress, s.id));
    const nextId = progress.nextEpisodeId ?? (first && (await episodesOf(ctx, first.id))[0]?.id);
    const [next, state] = nextId
      ? await Promise.all([findItem(ctx, nextId), watchState(ctx, nextId)])
      : [];
    return { kind: "show", item, progress, seasons, next, state };
  }
  return undefined;
}

/** A season's page; undefined for one the profile cannot see. */
export async function readSeason(ctx: ViewerCtx, id: string): Promise<SeasonPage | undefined> {
  const item = await findItem(ctx, id);
  if (item?.kind !== "season") return undefined;
  const [episodes, states, show] = await Promise.all([
    episodesOf(ctx, id),
    watchStates(ctx, id),
    item.parentId ? findItem(ctx, item.parentId) : undefined,
  ]);
  return { item, show, episodes, states: Object.fromEntries(states) };
}

/** What the page's Play/Resume plays, with the episode it plays for a show; none when nothing. */
export function pagePlay(p: Page): { intent: PlayIntent; episode?: Item } | undefined {
  if (p.kind === "title") return { intent: resumeOrStart(p.item.id, p.state) };
  return p.next && { intent: resumeOrStart(p.next.id, p.state), episode: p.next };
}

/** What the season page's Play/Resume plays: core's playTarget among its episodes. */
export function seasonPlay(p: SeasonPage): { intent: PlayIntent; episode: Item } | undefined {
  const target = playTarget(p.episodes, new Map(Object.entries(p.states)));
  return (
    target && {
      intent: resumeOrStart(target.episode.id, p.states[target.episode.id]),
      episode: target.episode,
    }
  );
}

/** "Season 2", or a special season's own title. */
export const seasonTitle = (s: Item) =>
  s.seasonNumber && s.seasonNumber > 0 ? `Season ${s.seasonNumber}` : title(s);

export const yearOf = (i: Item) =>
  i.parsedYear ?? (Number(i.metadata?.releaseDate?.slice(0, 4)) || undefined);

type Params = Record<string, string>;

/** The params of a page opened from a page with params, passing on alone, as from Search. */
export const onward = (params: Params, id: string): Params =>
  params.alone === "1" ? { id, alone: "1" } : { id };

/**
 * The player's params for what a page with params plays: alone when opened from Search, else in
 * the playlist row or collection the page was opened in, when it plays the page's own title.
 */
export const pagePlayer = (intent: PlayIntent, params: Params) => {
  const at = intent.id === params.id ? containerFrom(params) : undefined;
  return playerParams(at ? { ...intent, in: at } : intent, params.alone === "1");
};

/** A show page's seasons as tiles, each opening its season's page. */
export function seasonTiles(p: Extract<Page, { kind: "show" }>, params: Params): TileData[] {
  return p.seasons.map((s) => ({
    id: s.id,
    title: seasonTitle(s),
    line: seasonSub(s, seasonEpisodes(p.progress, s.id), p.item.metadata?.runtimeMinutes),
    art: s.posterUrl,
    step: seasonStep(p.progress, s.id),
    open: { name: "season", params: onward(params, s.id) },
    play: { id: s.id, kind: "season" },
    alone: params.alone === "1",
  }));
}
