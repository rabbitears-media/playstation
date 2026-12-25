// What Up next offers when a title ends: the server's pick for the profile, in
// the playlist or collection the title plays in, and nothing for a title
// played alone, as from Search.
import { upNext, type ViewerCtx } from "@rabbit-ears/core/data";

/** Up next's countdown while the profile's autoplay is on, as Account.autoplay has it. */
export const COUNTDOWN_SECONDS = 10;

/** The container a title plays in: a playlist with its play-order row, or a collection. */
export interface Container {
  playlistId?: string;
  index?: number;
  collectionId?: string;
}

export type Next = NonNullable<Awaited<ReturnType<typeof upNext>>>;

/** What plays after itemId; undefined for nothing, alone or when the server cannot say. */
export const nextUp = (
  ctx: ViewerCtx,
  itemId: string,
  alone: boolean,
  from: Container = {},
): Promise<Next | undefined> =>
  alone ? Promise.resolve(undefined) : upNext(ctx, itemId, from).catch(() => undefined);

/** The player route's params for next, from the start, in its edition and the container it plays in. */
export function nextParams(next: Next, from: Container): Record<string, string> {
  const params = {
    id: next.itemId,
    from: "start",
    ...(next.editionId ? { edition: next.editionId } : {}),
  };
  if (from.playlistId && next.index !== undefined)
    return { ...params, playlist: from.playlistId, n: String(next.index) };
  return next.collectionId ? { ...params, collection: next.collectionId } : params;
}
