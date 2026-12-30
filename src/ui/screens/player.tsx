// The video player: the picture, and over it, while the remote is in use or
// the picture is paused, the title, the time played and left, and the seek
// bar. OK and Play pause and play; left and right skip by the profile's
// amounts; Back leaves, ending the session where it is. At the end, Up next
// counts down to what the server plays next, in the playlist or collection the
// title plays in, unless the title plays alone. During an intro or credits,
// Skip Intro or Skip Credits shows with focus, so OK skips.
import { ok } from "@rabbit-ears/core";
import { NEXT_UP } from "@rabbit-ears/core/copy";
import { epCode, epTitle, setAutoplay, title } from "@rabbit-ears/core/data";
import { clock, join } from "@rabbit-ears/core/format";
import { SKIP_LABEL, skipMode, type Segment } from "@rabbit-ears/core/segments";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Page } from "../../app/detail";
import { PATIENCE } from "../../app/mismatch";
import { editionFor, play, startAt, type Playing } from "../../app/playback";
import {
  COUNTDOWN_SECONDS,
  nextParams,
  nextUp,
  type Container,
  type Next,
} from "../../app/up-next";
import { focusFirst } from "../focus";
import { useAction } from "../input";
import { useModel, useModelState } from "../model-context";
import { useNavActions, type Params } from "../nav";
import "./player.css";

/** Controls fade this long after the last press while playing. */
const IDLE_MS = 5000;
/** Skips held or pressed in a row add up; the picture moves once they pause this long. */
const SETTLE_MS = 600;

/** The route's playlist with n, its play-order row, or collection. */
const containerOf = (playlist?: string, n?: string, collection?: string): Container =>
  playlist
    ? { playlistId: playlist, index: n === undefined ? undefined : Number(n) }
    : collection
      ? { collectionId: collection }
      : {};

/** The queries showing the profile's watching, which a session moves. */
const WATCHING = ["home", "watch-states", "show-progress", "detail", "season", "search"];

export function Player({ params }: { params: Params }) {
  // Up next replaces this screen with the next title's, which starts afresh.
  return <PlayerScreen key={JSON.stringify(params)} params={params} />;
}

function PlayerScreen({ params }: { params: Params }) {
  const model = useModel();
  const { server, me, profileId } = useModelState();
  const nav = useNavActions();
  const queries = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [target, setTarget] = useState<number>();
  const [shown, setShown] = useState(true);
  const [error, setError] = useState<string>();
  // The video played to its end; Up next or the pop that follows is not yet shown.
  const [ended, setEnded] = useState(false);
  const [next, setNext] = useState<Next>();
  const [segment, setSegment] = useState<Segment>();
  const playing = useRef<Playing>(undefined);
  const skipButton = useRef<HTMLButtonElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const profile = me?.profiles.find((p) => p.id === profileId);
  // Read as each segment comes up, so the session need not start again for a change.
  const modes = useRef(profile);
  useEffect(() => {
    modes.current = profile;
  });
  const { id, from, alone, playlist, n, collection, edition } = params;
  const { pop, replace, hold } = nav;

  const item = useQuery({
    queryKey: ["item", profileId, id],
    queryFn: ({ signal }) =>
      ok(model.viewerFor(signal).api.GET("/items/{itemId}", { params: { path: { itemId: id } } })),
    // The detail page read this item; its title need not be asked for again.
    initialData: () => {
      const page = queries.getQueryData<Page>(["detail", id, profileId]);
      return page?.item.id === id ? page.item : undefined;
    },
  });

  useEffect(() => {
    const v = video.current!;
    let left = false;
    // The screens below wait until the server has the session's end. Held from the start, so the
    // render that shows them again is held too.
    const release = hold();
    const where = containerOf(playlist, n, collection);
    void editionFor(model.viewer, id, from, edition).then((editionId) => {
      if (left) return;
      playing.current = play({
        api: model.api,
        base: server!.base,
        playback: model.platform.playback,
        video: v,
        start: {
          profileId: profileId!,
          itemId: id,
          positionMs: startAt(from),
          editionId,
          ...where,
        },
        device: model.platform.deviceName,
        skipMode: (kind) => skipMode(modes.current ?? {}, kind),
        segment: setSegment,
        ended: async () => {
          const up = await nextUp(model.viewer, id, alone === "1", where);
          if (left) return;
          if (up) setNext(up);
          else pop();
        },
        failed: setError,
        onHide: model.platform.lifecycle.onHide,
        onClose: model.platform.lifecycle.onClose,
        fetch: model.fetch,
      });
    });
    const off = new AbortController();
    const listen = { signal: off.signal };
    // A first frame shows the controls, paused when the device refused to start playing.
    v.addEventListener(
      "loadeddata",
      () => {
        setStarted(true);
        setPaused(v.paused);
      },
      listen,
    );
    // The controls' fade counts from when the picture starts, not from while it loads.
    v.addEventListener(
      "playing",
      () => {
        setStarted(true);
        clearTimeout(idle.current);
        idle.current = setTimeout(() => setShown(false), IDLE_MS);
      },
      listen,
    );
    v.addEventListener("play", () => setPaused(false), listen);
    v.addEventListener("pause", () => setPaused(true), listen);
    v.addEventListener("ended", () => setEnded(true), listen);
    return () => {
      left = true;
      off.abort();
      clearTimeout(idle.current);
      clearTimeout(settle.current);
      // What shows watching is read again, once, as each screen shows after the session's end, or
      // after PATIENCE if the server is slow to give it.
      let freed = false;
      const free = () => {
        if (freed) return;
        freed = true;
        clearTimeout(patience);
        void queries.invalidateQueries({
          predicate: (q) => WATCHING.includes(q.queryKey[0] as string),
          refetchType: "none",
        });
        release();
      };
      const patience = setTimeout(free, PATIENCE);
      void Promise.resolve(playing.current?.close()).finally(free);
    };
  }, [
    model,
    server,
    profileId,
    id,
    from,
    alone,
    playlist,
    n,
    collection,
    edition,
    pop,
    hold,
    queries,
  ]);

  // A card takes focus as it shows.
  useEffect(() => {
    if ((next || error) && root.current) focusFirst(root.current);
  }, [next, error]);

  const skipShown = !!segment && !next && !error;
  useEffect(() => {
    if (skipShown) skipButton.current?.focus({ preventScroll: true });
  }, [skipShown, segment]);

  const poke = () => {
    setShown(true);
    clearTimeout(idle.current);
    idle.current = setTimeout(() => setShown(false), IDLE_MS);
  };

  const commit = () => {
    clearTimeout(settle.current);
    if (target !== undefined) playing.current?.seek(target);
    setTarget(undefined);
  };

  const skip = (seconds: number) => {
    const v = video.current!;
    const end = (Number.isFinite(v.duration) ? v.duration * 1000 : 0) || Infinity;
    const t = Math.max(0, Math.min(end, (target ?? v.currentTime * 1000) + seconds * 1000));
    setTarget(t);
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      playing.current?.seek(t);
      setTarget(undefined);
    }, SETTLE_MS);
  };

  const toggle = () => {
    const v = video.current!;
    if (target !== undefined) commit();
    else if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };

  const playNext = useCallback(
    () => next && replace("player", nextParams(next, containerOf(playlist, n, collection))),
    [next, replace, playlist, n, collection],
  );

  useAction((a) => {
    if (error || next) {
      // The card's buttons take the rest.
      if (a === "back") pop();
      else if (a === "playPause" && next) playNext();
      else return false;
      return true;
    }
    if (ended) {
      // Anything else would play the ended video again, under the card to come.
      if (a === "back") pop();
      return true;
    }
    poke();
    if (!started) {
      // OK starts a stream the device would not start by itself.
      if (a === "back") pop();
      else if (a === "select" || a === "playPause") void video.current!.play().catch(() => {});
      return true;
    }
    switch (a) {
      case "select":
        if (skipShown && target === undefined) playing.current?.skipSegment();
        else toggle();
        break;
      case "playPause":
        toggle();
        break;
      case "left":
        skip(-(profile?.skipBackSeconds ?? 10));
        break;
      case "right":
        skip(profile?.skipForwardSeconds ?? 10);
        break;
      case "back":
        pop();
        break;
    }
    return true;
  });

  const i = item.data;
  const heading = i ? (i.kind === "episode" ? (i.showTitle ?? title(i)) : title(i)) : "";
  const line = i?.kind === "episode" ? join(epCode(i), epTitle(i)) : "";
  const controls = started && !error && !next && (shown || paused || target !== undefined);

  return (
    <div className="screen player" data-layer data-testid="player" ref={root}>
      <video ref={video} className="player-video" playsInline />
      {!started && !error ? <div className="player-center">Loading…</div> : null}
      <div
        className={controls ? "player-controls" : "player-controls faded"}
        data-testid="player-controls"
      >
        <div className="player-heading">
          <span className="player-title">{heading}</span>
          {paused ? <span className="player-tag">Paused</span> : null}
        </div>
        {line ? <div className="player-line">{line}</div> : null}
        <div className="player-bar">
          <span className="player-glyph" aria-label={paused ? "Paused" : "Playing"}>
            {paused ? "▶" : "❚❚"}
          </span>
          <Clock video={video} live={controls} target={target} />
        </div>
      </div>
      {skipShown ? (
        <button
          ref={skipButton}
          className="button primary player-skip"
          data-focusable
          data-testid="player-skip"
          onClick={() => playing.current?.skipSegment()}
        >
          {SKIP_LABEL[segment.kind]}
        </button>
      ) : null}
      {next ? (
        <UpNext
          title={next.title}
          autoplay={profile?.autoplay !== false}
          onAutoplay={(on) => {
            if (me)
              model.setMe({
                ...me,
                profiles: me.profiles.map((p) => (p.id === profileId ? { ...p, autoplay: on } : p)),
              });
            void setAutoplay(model.viewer, on).catch(() => {});
          }}
          play={playNext}
          cancel={pop}
        />
      ) : null}
      {error ? (
        <div className="player-center">
          <div className="player-card">
            <div className="player-card-title">{error}</div>
            <div className="player-buttons">
              <button className="button" data-focusable data-autofocus onClick={pop}>
                Back
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The time played and left, and the bar, as the video's own events move them; target, a seek's
 * destination, shows instead of the playhead. It follows the video only while live, so a hidden
 * clock costs nothing, and paints the current time as it goes live.
 */
function Clock(p: { video: RefObject<HTMLVideoElement | null>; live: boolean; target?: number }) {
  const [pos, setPos] = useState({ ms: 0, durationMs: 0 });
  const { video, live } = p;
  useEffect(() => {
    const v = video.current;
    if (!live || !v) return;
    const paint = () =>
      setPos({
        ms: v.currentTime * 1000,
        durationMs: Number.isFinite(v.duration) ? v.duration * 1000 : 0,
      });
    paint();
    const off = new AbortController();
    v.addEventListener("timeupdate", paint, { signal: off.signal });
    v.addEventListener("durationchange", paint, { signal: off.signal });
    return () => off.abort();
  }, [video, live]);
  const at = p.target ?? pos.ms;
  return (
    <>
      <span className="player-time">{clock(at / 1000)}</span>
      <div className="player-track">
        <div
          className="player-fill"
          style={{ width: `${pos.durationMs ? (100 * at) / pos.durationMs : 0}%` }}
        />
      </div>
      <span className="player-time">{`-${clock(Math.max(0, pos.durationMs - at) / 1000)}`}</span>
    </>
  );
}

function UpNext(p: {
  title: string;
  autoplay: boolean;
  onAutoplay: (on: boolean) => void;
  play: () => void;
  cancel: () => void;
}) {
  const [left, setLeft] = useState(COUNTDOWN_SECONDS);
  const { autoplay, play } = p;
  useEffect(() => {
    if (!autoplay) return;
    const t = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(t);
  }, [autoplay]);
  useEffect(() => {
    if (autoplay && left <= 0) play();
  }, [autoplay, left, play]);
  return (
    <div className="player-card player-next">
      <div className="player-card-title">{`${NEXT_UP}: ${p.title}`}</div>
      {autoplay ? <div className="player-line">{`Plays in ${Math.max(0, left)}s`}</div> : null}
      <div className="player-buttons" data-section>
        <button className="button primary" data-focusable data-autofocus onClick={p.play}>
          Play now
        </button>
        <button className="button" data-focusable onClick={p.cancel}>
          Cancel
        </button>
        <button
          className="button"
          data-focusable
          onClick={() => {
            setLeft(COUNTDOWN_SECONDS);
            p.onAutoplay(!autoplay);
          }}
        >
          {autoplay ? "Autoplay: On" : "Autoplay: Off"}
        </button>
      </div>
    </div>
  );
}
