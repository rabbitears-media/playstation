// Tiles of titles and the rows and grids they sit in: art with the watch mark and progress bar
// over it, then the title and its line. The Play key plays a tile as its page's Play/Resume would.
import { serverUrl } from "@rabbit-ears/core/server-url";
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { readProgress, readStates, type TileData } from "../app/library";
import type { Model } from "../app/model";
import { playRoute } from "../app/play-key";
import { setPlayKey } from "./input";
import { useModel, useModelSelector } from "./model-context";
import { observeNear } from "./near";
import { useNavActions, type Params, type Route } from "./nav";
import { WatchMark } from "./watch-mark";
import "./tiles.css";

/**
 * How long a read of a whole set is reused, as on passing a tab again: a tab's titles and the
 * marks. The player's exit marks the marks stale sooner.
 */
export const WHOLE_SET_STALE_MS = 5 * 60_000;

/** Every watch state of the profile, marking the Movies tab and Search. */
export const statesQuery = (model: Model, profileId: string | undefined) =>
  queryOptions({
    queryKey: ["watch-states", profileId],
    queryFn: ({ signal }) => readStates(model.viewerFor(signal)),
    staleTime: WHOLE_SET_STALE_MS,
  });

/** The profile's progress through every show, marking the TV tab and Search. */
export const progressQuery = (model: Model, profileId: string | undefined) =>
  queryOptions({
    queryKey: ["show-progress", profileId],
    queryFn: ({ signal }) => readProgress(model.viewerFor(signal)),
    staleTime: WHOLE_SET_STALE_MS,
  });

/** Revokes an artwork object URL once its query leaves the cache, unused for gcTime. */
export function revokeRemovedArt(qc: QueryClient) {
  return qc.getQueryCache().subscribe((e) => {
    const url = e.query.state.data;
    if (e.type === "removed" && e.query.queryKey[0] === "art" && typeof url === "string")
      URL.revokeObjectURL(url);
  });
}

/**
 * An image object URL for a server-relative artwork path. Images load with the device's token,
 * as the page and the server have different origins. An address names one image forever, so its
 * query is static: never refetched, which would leave a second object URL.
 */
export function useArt(path: string | undefined): string | undefined {
  const model = useModel();
  const base = useModelSelector((s) => s.server?.base);
  const token = useModelSelector((s) => s.token);
  const url = useMemo(() => serverUrl(base, path), [base, path]);
  const { data } = useQuery({
    queryKey: ["art", url],
    enabled: !!url && !!token,
    staleTime: "static",
    retry: false,
    queryFn: async ({ signal }) => {
      const req = new Request(url!, { headers: { Authorization: `Bearer ${token}` }, signal });
      const res = await model.fetch(req);
      if (!res.ok) throw new Error(`Artwork answered ${res.status}`);
      return URL.createObjectURL(await res.blob());
    },
  });
  return url && data;
}

// The screen stacks a push has been made from: a second push from one before it re-renders is
// a second press of the same key.
const pushedFrom = new WeakSet<Route[]>();

/**
 * Pushes the player once per press. A press while the last one's requests are pending does
 * nothing, and so does an answer that lands after the screens changed or the tab did, unmounting
 * the pressed screen.
 */
export function usePlayer() {
  const model = useModel();
  const nav = useNavActions();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pending = useRef(false);
  return useMemo(() => {
    const push = (params: Params, from: Route[]) => {
      if (!mounted.current || nav.getStack() !== from || pushedFrom.has(from)) return;
      pushedFrom.add(from);
      nav.push("player", params);
    };
    return {
      now: (params: Params) => push(params, nav.getStack()),
      /** What a tile plays, alone when it says so, once the requests deciding it answer. */
      tile: (t: Pick<TileData, "play" | "alone">) => {
        if (pending.current) return;
        pending.current = true;
        const from = nav.getStack();
        playRoute(model.viewer, t)
          .then((params) => params && push(params, from))
          .catch((e) => console.error("Couldn’t play it.", e))
          .finally(() => (pending.current = false));
      },
    };
  }, [model, nav]);
}

/** Registers fn as the Play key of the element ref holds, for as long as it is mounted. */
export function usePlayKey<T extends Element>(fn: (() => void) | undefined) {
  const ref = useRef<T>(null);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const has = !!fn;
  useEffect(() => {
    const el = ref.current;
    setPlayKey(el, has ? () => fnRef.current?.() : undefined);
    return () => setPlayKey(el, undefined);
  }, [has]);
  return ref;
}

/** Whether the row a tile is in is near its scroll root's view; a row's art waits on it. */
const RowNear = createContext(true);

/**
 * Whether el has come near its nearest [data-scroll] container's view, or the window's, and stays
 * so; at once without IntersectionObserver. It does not look while wait.
 */
function useNear(ref: RefObject<Element | null>, wait = false): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (near || wait || !el) return;
    return observeNear(el, el.closest("[data-scroll]"), () => setNear(true));
  }, [ref, near, wait]);
  return near;
}

/**
 * lazy loads the image only once it is near the nearest [data-scroll] container's view, or the
 * window's, and the row it sits in is near its own; everywhere without IntersectionObserver, at
 * once.
 */
export function Art(p: { path?: string; className?: string; lazy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const rowNear = useContext(RowNear);
  const seen = useNear(ref, !p.lazy || !rowNear);
  const src = useArt(!p.lazy || seen ? p.path : undefined);
  return (
    <div className={p.className ?? "art"} ref={ref}>
      {src ? <img src={src} alt="" draggable={false} /> : null}
    </div>
  );
}

export function Bar({ fraction }: { fraction?: number }) {
  return fraction ? (
    <div className="bar">
      <div style={{ width: `${fraction * 100}%` }} />
    </div>
  ) : null;
}

/** OK opens the tile's page, or plays what has none, as a video. */
export const Tile = memo(function Tile({ tile, wide }: { tile: TileData; wide?: boolean }) {
  const nav = useNavActions();
  const player = usePlayer();
  const play = tile.play && (() => player.tile(tile));
  const ref = usePlayKey<HTMLButtonElement>(play);
  const { open } = tile;
  const watched = (tile.step ?? 0) >= 100;
  return (
    <button
      ref={ref}
      className={wide ? "tile wide" : "tile"}
      data-focusable
      data-testid={`tile-${tile.id}`}
      aria-label={tile.title}
      onClick={() => (open ? nav.push(open.name, open.params) : play?.())}
    >
      <div className="tile-art">
        <Art path={tile.art} lazy />
        <WatchMark step={tile.step} />
        {watched ? null : <Bar fraction={tile.fraction} />}
      </div>
      <span className="tile-title">{tile.title}</span>
      {tile.line ? <span className="tile-line">{tile.line}</span> : null}
    </button>
  );
});

/** A titled row of tiles that keeps its place, scrolling sideways. */
export const TileRow = memo(function TileRow(p: {
  title: string;
  tiles: TileData[];
  wide?: boolean;
  testid?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const near = useNear(ref);
  return (
    <RowNear.Provider value={near}>
      <section ref={ref} className="tile-row" data-testid={p.testid} aria-label={p.title}>
        <h2 className="row-title">{p.title}</h2>
        <div className="strip" data-section data-scroll>
          {p.tiles.map((t) => (
            <Tile key={t.id} tile={t} wide={p.wide} />
          ))}
          {p.children}
        </div>
      </section>
    </RowNear.Provider>
  );
});

/** A grid of poster tiles that keeps its place. */
export const TileGrid = memo(function TileGrid({ tiles }: { tiles: TileData[] }) {
  return (
    <div className="grid" data-section>
      {tiles.map((t) => (
        <Tile key={t.id} tile={t} />
      ))}
    </div>
  );
});
