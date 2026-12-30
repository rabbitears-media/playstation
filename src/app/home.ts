// Home's rows as the server decides them for the profile, in its order, each entry as its tile;
// Continue watching's first entry is the hero.
import { ok, type Schemas } from "@rabbit-ears/core";
import { artKey } from "@rabbit-ears/core/artwork";
import { CONTINUE_WATCHING, NEXT_UP } from "@rabbit-ears/core/copy";
import {
  epCode,
  epTitle,
  resumeFraction,
  title,
  today,
  type ViewerCtx,
} from "@rabbit-ears/core/data";
import {
  episodeSubOut,
  join,
  left,
  movieSub,
  runtime,
  showSub,
  videoSub,
} from "@rabbit-ears/core/format";
import { placeIn } from "@rabbit-ears/core/progress";
import { titleStep } from "@rabbit-ears/core/watched";
import { pageOf, type TileData } from "./library";
import { containerParams, editionOf, type Container, type Playable } from "./play-key";
import { showStep, stateStep } from "./watch-mark";

type Row = Schemas["HomeRow"];
type Entry = Schemas["HomeEntry"];

export const readHome = (ctx: ViewerCtx) =>
  ok(
    ctx.api.GET("/profiles/{profileId}/home", {
      params: { path: { profileId: ctx.profile.id }, query: { date: today() } },
    }),
  );

const ROW_LABELS: Record<Schemas["HomeRowKind"], string> = {
  continue_watching: CONTINUE_WATCHING,
  next_up: NEXT_UP,
  on_now: "On now",
  occasion: "Occasions",
  recently_added: "Recently added",
  new_videos: "New from your channels",
};

export const rowLabel = (kind: Schemas["HomeRowKind"]): string => ROW_LABELS[kind];

export const rowName = (row: Row): string =>
  row.kind === "occasion" && row.occasion
    ? row.occasion.headline || row.occasion.name
    : rowLabel(row.kind);

/** A season or an episode out of its show is named by its show. */
export const entryTitle = (e: Entry): string =>
  e.item
    ? ((e.item.kind === "episode" || e.item.kind === "season" ? e.item.showTitle : undefined) ??
      title(e.item))
    : (e.video?.title ?? e.station?.name ?? "");

/** The playlist or collection an entry is the current row of, with its progress. */
const containerOf = (e: Entry) =>
  e.playlist && e.playlistProgress
    ? { name: e.playlist.name, progress: e.playlistProgress }
    : e.collection && e.collectionProgress
      ? { name: e.collection.name, progress: e.collectionProgress }
      : undefined;

const runtimeMs = (i: Schemas["Item"]) => (i.metadata?.runtimeMinutes ?? 0) * 60_000;

/** The tile's step; none for what carries no watch state. */
function entryStep(e: Entry) {
  if (e.video) return titleStep(e.video.watched, e.video.positionMs, e.video.durationMs);
  if (e.item?.kind === "show") return showStep(e.showProgress);
  if (e.item?.kind === "movie" || e.item?.kind === "episode")
    return stateStep(e.watchState, runtimeMs(e.item));
  return undefined;
}

/** What a tile says under its title, as a movie's `1h 20m · 1964`. */
function entrySub(e: Entry): string {
  const { item, video } = e;
  if (video) return videoSub(video, true);
  if (!item) return "";
  const where = containerOf(e);
  if (where) return placeIn(where.progress, where.name);
  if (item.kind === "movie") return movieSub(item);
  if (item.kind === "show") return showSub(item, e.showProgress?.seasons);
  if (item.kind === "episode") return episodeSubOut(item, item.showTitle);
  return runtime(item.metadata?.runtimeMinutes);
}

/** What is left of a title in progress, as `S1 E5 · 18m left`; named adds the episode's title. */
function leftLine(e: Entry, named: boolean): string {
  const { item, video } = e;
  if (video)
    return join(
      video.channelTitle,
      left(video.durationMs && video.durationMs / 60000, video.positionMs),
    );
  if (!item) return "";
  return join(
    item.kind === "episode" && epCode(item),
    item.kind === "episode" && named && epTitle(item),
    left(item.metadata?.runtimeMinutes, e.watchState?.positionMs ?? 0),
  );
}

const fractionOf = (e: Entry) =>
  e.video
    ? resumeFraction(e.video, e.video.durationMs)
    : e.item && resumeFraction(e.watchState, runtimeMs(e.item));

/** The playlist row or collection the entry plays in, which moves on as it plays. */
const containerIn = (e: Entry): Container | undefined =>
  e.playlist && e.playlistProgress
    ? { playlist: e.playlist.id, n: e.playlistProgress.index }
    : e.collection && e.collectionProgress
      ? { collection: e.collection.id }
      : undefined;

/** The entry's page, told the container its Play/Resume plays the title in. */
const pageIn = (e: Entry): TileData["open"] => {
  const page = e.item && pageOf(e.item);
  return page && { ...page, params: { ...page.params, ...containerParams(containerIn(e)) } };
};

const playableOf = (e: Entry): Playable | undefined => {
  const at = containerIn(e);
  const p = e.item
    ? { id: e.item.id, kind: e.item.kind }
    : e.video && { id: e.video.id, kind: "video" };
  return p && (at ? { ...p, in: at } : p);
};

/** The entry as its tile; wide shows a movie's or show's backdrop, inProgress says what is left. */
export function entryTile(e: Entry, o: { wide?: boolean; inProgress?: boolean } = {}): TileData {
  const { item, video, station } = e;
  const where = containerOf(e);
  return {
    id: item?.id ?? video?.id ?? station?.id ?? "",
    title: entryTitle(e),
    line: o.inProgress
      ? join(leftLine(e, false), where && placeIn(where.progress, where.name))
      : entrySub(e),
    art: item ? artKey(item, o.wide) : (video?.posterUrl ?? station?.imageUrl),
    step: entryStep(e),
    fraction: fractionOf(e),
    open: pageIn(e),
    play: playableOf(e),
  };
}

/** Continue watching's first title, drawn large with Resume and Details. */
export interface Hero {
  id: string;
  title: string;
  /** What is left, as `S1 E5 · The Bit · 18m left`. */
  line: string;
  /** Where its playlist or collection has got to, as `4 of 27 in Mix`. */
  place?: string;
  /** Server-relative. */
  art?: string;
  fraction?: number;
  open?: TileData["open"];
  /** The edition its resume position belongs to, from the entry's watch state. */
  edition?: string;
  /** The playlist row or collection its Resume plays it in. */
  in?: Container;
}

export function heroOf(e: Entry): Hero | undefined {
  const id = e.item?.id ?? e.video?.id;
  if (!id) return undefined;
  const where = containerOf(e);
  return {
    id,
    title: entryTitle(e),
    line: leftLine(e, true),
    place: where && placeIn(where.progress, where.name),
    art: e.item ? artKey(e.item, true) : e.video?.posterUrl,
    fraction: fractionOf(e),
    open: pageIn(e),
    edition: editionOf(e.watchState),
    in: containerIn(e),
  };
}

export interface HomeSection {
  /** Unique among the rows. */
  key: string;
  kind: Schemas["HomeRowKind"];
  title: string;
  hero?: Hero;
  tiles: TileData[];
  wide: boolean;
}

/**
 * The rows in the server's order. Continue watching is its first title as the hero, then the rest,
 * wide and saying what is left, under Also in progress. Next up and new videos are wide; On now is
 * left out.
 */
export function homeSections(home: Schemas["Home"]): HomeSection[] {
  return home.rows.flatMap((row, i): HomeSection[] => {
    // A kind a newer server adds is left out.
    if (!Object.hasOwn(ROW_LABELS, row.kind)) return [];
    const key = `${row.kind}-${row.occasion?.id ?? i}`;
    // An entry of a kind a newer server adds is left out.
    const entries = row.entries.filter((e) => e.item ?? e.video ?? e.station);
    if (row.kind === "continue_watching") {
      const [first, ...also] = entries;
      const hero = first && heroOf(first);
      if (!hero && !also.length) return [];
      return [
        {
          key,
          kind: row.kind,
          title: "Also in progress",
          hero,
          tiles: also.map((e) => entryTile(e, { wide: true, inProgress: true })),
          wide: true,
        },
      ];
    }
    // Stations do not play on this client yet.
    if (!entries.length || row.kind === "on_now") return [];
    const wide = row.kind === "next_up" || row.kind === "new_videos";
    return [
      {
        key,
        kind: row.kind,
        title: rowName(row),
        tiles: entries.map((e) => entryTile(e, { wide })),
        wide,
      },
    ];
  });
}
