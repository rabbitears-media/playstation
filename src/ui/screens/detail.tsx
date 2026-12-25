// A movie's, episode's or show's page, and a season's: the backdrop, the title and its facts,
// Play or Resume, the overview, and a show's seasons or a season's episodes. Opened from Search
// (params.alone "1"), its Play and those of the pages it opens play alone.
import type { Schemas } from "@rabbit-ears/core";
import { TRY_AGAIN } from "@rabbit-ears/core/copy";
import {
  epCode,
  epTitle,
  inProgress,
  resumeFraction,
  seasonStep,
  title,
} from "@rabbit-ears/core/data";
import {
  airDate,
  episodeSub,
  join,
  left,
  plural,
  runtime,
  seasonSub,
} from "@rabbit-ears/core/format";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import {
  pagePlay,
  readDetail,
  readSeason,
  seasonPlay,
  seasonTitle,
  yearOf,
  type Page,
  type SeasonPage,
} from "../../app/detail";
import { playerParams, resumeOrStart, type PlayIntent } from "../../app/play-key";
import { stateStep } from "../../app/watch-mark";
import { focusFirst } from "../focus";
import { useModel, useModelState } from "../model-context";
import { useNav, type Params } from "../nav";
import { Art, Bar, TileRow, usePlayKey } from "../tiles";
import { WatchMark } from "../watch-mark";
import "./detail.css";

type Item = Schemas["Item"];

/** Pushes the player for intent, alone when the page was opened from Search. */
function usePlayIntent(params: Params) {
  const nav = useNav();
  return (intent: PlayIntent) => nav.push("player", playerParams(intent, params.alone === "1"));
}

/** The params of a page opened from this one, passing alone on. */
const onward = (params: Params, id: string): Params =>
  params.alone === "1" ? { id, alone: "1" } : { id };

/** The screen around a page's data: loading, failing, missing, then the page, focused once shown. */
function Screen<T>(p: {
  testid: string;
  query: UseQueryResult<T | undefined>;
  missing: string;
  children: (data: T) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const shown = p.query.data;
  useEffect(() => {
    const el = root.current;
    if (el && !el.contains(document.activeElement)) focusFirst(el);
  }, [shown, p.query.isError]);
  return (
    <div className="screen detail" data-layer data-testid={p.testid} ref={root}>
      {p.query.isPending ? (
        <p className="note">Loading…</p>
      ) : p.query.isError ? (
        <>
          <p className="note">Couldn’t load it.</p>
          <button className="button retry" data-focusable onClick={() => p.query.refetch()}>
            {TRY_AGAIN}
          </button>
        </>
      ) : !shown ? (
        <p className="note">{p.missing}</p>
      ) : (
        p.children(shown)
      )}
    </div>
  );
}

export function Detail({ params }: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const query = useQuery({
    queryKey: ["detail", params.id, profileId],
    queryFn: () => readDetail(model.viewer, params.id),
  });
  return (
    <Screen testid="detail" query={query} missing="This isn’t available.">
      {(page) => <DetailPage page={page} params={params} />}
    </Screen>
  );
}

function DetailPage({ page, params }: { page: Page; params: Params }) {
  const play = usePlayIntent(params);
  const target = pagePlay(page);
  const ref = usePlayKey<HTMLDivElement>(target && (() => play(target.intent)));
  const { item } = page;
  const episode = page.kind === "title" && item.kind === "episode";
  const resuming = target?.intent.from === "resume";
  const minutes = item.metadata?.runtimeMinutes;
  const year = yearOf(item);
  const heading = episode
    ? `${item.episodeNumber ? `${item.episodeNumber}. ` : ""}${epTitle(item) || epCode(item)}`
    : `${title(item)}${year ? ` (${year})` : ""}`;
  const eyebrow =
    page.kind === "title" && episode
      ? join(page.show && title(page.show), page.season && seasonTitle(page.season))
      : undefined;
  const genres = item.genres?.map((g) => g.name).join(", ");
  const regular = page.kind === "show" ? page.seasons.filter((s) => s.seasonNumber).length : 0;
  const facts =
    page.kind === "show"
      ? join(runtime(minutes), regular > 0 && plural(regular, "season"), genres)
      : episode
        ? join(runtime(minutes), airDate(item.metadata?.releaseDate))
        : join(runtime(minutes), genres);
  const rating =
    item.metadata?.contentRating ||
    (page.kind === "title" ? page.show?.metadata?.contentRating : undefined);
  const state = page.kind === "title" ? page.state : target && page.states.get(target.intent.id);
  const resumeMinutes = page.kind === "show" ? target?.episode?.metadata?.runtimeMinutes : minutes;
  const leftLine =
    resuming && state && resumeMinutes
      ? left(resumeMinutes, state.positionMs) +
        (page.kind === "show" && target?.episode ? ` in ${epCode(target.episode)}` : "")
      : undefined;
  const backdrop = item.backdropUrl ?? (page.kind === "title" ? page.show?.backdropUrl : undefined);
  return (
    <div ref={ref} className="page">
      <Art path={backdrop} className="art backdrop" />
      <div className="head">
        <div className="poster-box">
          <Art
            path={item.posterUrl}
            className={
              episode ? "art still" : page.kind === "show" ? "art poster show" : "art poster"
            }
          />
          {page.kind === "title" && inProgress(page.state) ? (
            <Bar fraction={resumeFraction(page.state, (minutes ?? 0) * 60_000)} />
          ) : null}
        </div>
        <div className="info">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1 className="title">{heading}</h1>
          <p className="facts">
            {rating ? <span className="rating">{rating}</span> : null}
            {facts}
            {leftLine ? <span className="left">{leftLine}</span> : null}
          </p>
          <div className="actions" data-section>
            {target ? (
              <button
                className="button primary"
                data-focusable
                data-autofocus
                data-testid="play"
                onClick={() => play(target.intent)}
              >
                {resuming ? "Resume" : "Play"}
              </button>
            ) : null}
            {page.kind === "show" && target?.episode ? (
              <span className="span">{join(epCode(target.episode), epTitle(target.episode))}</span>
            ) : null}
          </div>
          {item.metadata?.overview ? <p className="overview">{item.metadata.overview}</p> : null}
        </div>
      </div>
      {page.kind === "show" && page.seasons.length ? (
        <TileRow
          title="Seasons"
          tiles={page.seasons.map((s) => {
            const eps = page.episodes.get(s.id) ?? [];
            return {
              id: s.id,
              title: seasonTitle(s),
              line: seasonSub(s, eps.length, minutes, eps[0]),
              art: s.posterUrl,
              step: seasonStep(page.progress, s.id),
              open: { name: "season", params: onward(params, s.id) },
              play: { id: s.id, kind: "season" },
              alone: params.alone === "1",
            };
          })}
        />
      ) : null}
    </div>
  );
}

export function Season({ params }: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const query = useQuery({
    queryKey: ["season", params.id, profileId],
    queryFn: () => readSeason(model.viewer, params.id),
  });
  return (
    <Screen testid="season" query={query} missing="This season isn’t available.">
      {(page) => <SeasonView page={page} params={params} />}
    </Screen>
  );
}

function SeasonView({ page, params }: { page: SeasonPage; params: Params }) {
  const play = usePlayIntent(params);
  const target = seasonPlay(page);
  const ref = usePlayKey<HTMLDivElement>(target && (() => play(target.intent)));
  const { item, show, episodes } = page;
  const first = episodes[0];
  const minutes =
    item.metadata?.runtimeMinutes ??
    show?.metadata?.runtimeMinutes ??
    first?.metadata?.runtimeMinutes;
  const year = yearOf(item) ?? (first && yearOf(first));
  return (
    <div ref={ref} className="page season-page">
      <Art path={item.backdropUrl ?? show?.backdropUrl} className="art backdrop" />
      <div className="season-side">
        <Art path={item.posterUrl} className="art poster small" />
        {show ? <p className="eyebrow">{title(show)}</p> : null}
        <h1 className="title">{`${seasonTitle(item)}${year ? ` (${year})` : ""}`}</h1>
        <p className="facts">
          {show?.metadata?.contentRating ? (
            <span className="rating">{show.metadata.contentRating}</span>
          ) : null}
          {join(runtime(minutes), episodes.length > 0 && plural(episodes.length, "episode"))}
        </p>
        <div className="actions" data-section>
          {target ? (
            <button
              className="button primary"
              data-focusable
              data-testid="play"
              onClick={() => play(target.intent)}
            >
              {target.intent.from === "resume" ? "Resume" : "Play"}
            </button>
          ) : null}
        </div>
        {target ? (
          <p className="span">{join(epCode(target.episode), epTitle(target.episode))}</p>
        ) : null}
        {item.metadata?.overview ? <p className="overview">{item.metadata.overview}</p> : null}
      </div>
      <div className="episodes" data-section>
        {episodes.map((e) => (
          <EpisodeRow
            key={e.id}
            episode={e}
            state={page.states.get(e.id)}
            current={e.id === target?.episode.id}
            params={params}
          />
        ))}
      </div>
    </div>
  );
}

function EpisodeRow(p: {
  episode: Item;
  state?: Schemas["WatchState"];
  current: boolean;
  params: Params;
}) {
  const nav = useNav();
  const play = usePlayIntent(p.params);
  const { episode: e, state } = p;
  const ref = usePlayKey<HTMLButtonElement>(() => play(resumeOrStart(e.id, state)));
  const minutes = e.metadata?.runtimeMinutes;
  const step = stateStep(state, (minutes ?? 0) * 60_000);
  return (
    <button
      ref={ref}
      className={p.current ? "episode current" : "episode"}
      data-focusable
      data-autofocus={p.current || undefined}
      data-testid={`tile-${e.id}`}
      onClick={() => nav.push("detail", onward(p.params, e.id))}
    >
      <div className="episode-art">
        <Art path={e.posterUrl ?? e.backdropUrl} />
        <WatchMark step={step} />
        {step < 100 ? <Bar fraction={resumeFraction(state, (minutes ?? 0) * 60_000)} /> : null}
      </div>
      <div className="episode-text">
        <span className="episode-title">{`${e.episodeNumber ?? 0}. ${epTitle(e) || epCode(e)}`}</span>
        <span className="episode-line">
          {join(
            episodeSub(e),
            state && minutes && inProgress(state) && left(minutes, state.positionMs),
          )}
        </span>
        {e.metadata?.overview ? <span className="episode-line">{e.metadata.overview}</span> : null}
      </div>
    </button>
  );
}
