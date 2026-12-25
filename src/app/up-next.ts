// What Up next offers when a title ends: the server's pick for the profile,
// and nothing for a title played alone, as from Search.
import { upNext, type ViewerCtx } from "@rabbit-ears/core/data";

/** Up next's countdown while the profile's autoplay is on, as Account.autoplay has it. */
export const COUNTDOWN_SECONDS = 10;

/** What plays after itemId; undefined for nothing, alone or when the server cannot say. */
export const nextUp = (ctx: ViewerCtx, itemId: string, alone: boolean) =>
  alone ? Promise.resolve(undefined) : upNext(ctx, itemId).catch(() => undefined);
