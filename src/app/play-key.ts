// What Play plays for an item, the same from a tile's Play key as from OK on its page's
// Play/Resume: a movie, episode or video resumes where it has a resume position, else starts; a
// show plays the episode its progress names (ShowProgress.nextEpisodeId), else its first; a
// season the episode core's playTarget picks among its own.
import {
  episodesOf,
  inProgress,
  oneShowProgress,
  playTarget,
  seasonsOf,
  watchState,
  watchStates,
  type ViewerCtx,
  type WatchState,
} from "@rabbit-ears/core/data";

export interface PlayIntent {
  id: string;
  from: "resume" | "start";
}

/** An item Play can be asked of, by kind: a movie, show, season, episode or video. */
export interface Playable {
  id: string;
  kind: string;
}

export const resumeOrStart = (id: string, w: WatchState | undefined): PlayIntent => ({
  id,
  from: inProgress(w) ? "resume" : "start",
});

/** The player route's params; alone, as from Search, lets nothing follow it. */
export const playerParams = (p: PlayIntent, alone = false): Record<string, string> =>
  alone ? { id: p.id, from: p.from, alone: "1" } : { id: p.id, from: p.from };

/** undefined when there is nothing to play, as a show without episodes. */
export async function playFor(ctx: ViewerCtx, i: Playable): Promise<PlayIntent | undefined> {
  switch (i.kind) {
    case "show": {
      const next = (await oneShowProgress(ctx, i.id)).nextEpisodeId;
      if (next) return resumeOrStart(next, await watchState(ctx, next));
      // Every episode watched: the first, specials last.
      const { seasons, episodes } = await seasonsOf(ctx, i.id);
      const first = seasons.flatMap((s) => episodes.get(s.id) ?? [])[0];
      return first && { id: first.id, from: "start" };
    }
    case "season": {
      const [eps, ws] = await Promise.all([episodesOf(ctx, i.id), watchStates(ctx, i.id)]);
      const target = playTarget(eps, ws);
      return target && { id: target.episode.id, from: target.resume ? "resume" : "start" };
    }
    case "movie":
    case "episode":
    case "video":
      return resumeOrStart(i.id, await watchState(ctx, i.id));
    default:
      return undefined;
  }
}

/** The player route's params for what a tile or page plays; undefined when it plays nothing. */
export async function playRoute(
  ctx: ViewerCtx,
  t: { play?: Playable; alone?: boolean },
): Promise<Record<string, string> | undefined> {
  const intent = t.play && (await playFor(ctx, t.play));
  return intent && playerParams(intent, t.alone);
}
