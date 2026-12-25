// Tiles of titles and the rows and grids they sit in: art with the watch mark and progress bar
// over it, then the title and its line. OK opens the tile's page; the Play key plays it as that
// page's Play/Resume would.
import { serverUrl } from "@rabbit-ears/core/server-url";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import type { TileData } from "../app/library";
import { playRoute } from "../app/play-key";
import { setPlayKey } from "./input";
import { useModel, useModelState } from "./model-context";
import { useNav } from "./nav";
import { WatchMark } from "./watch-mark";
import "./tiles.css";

/**
 * An image object URL for a server-relative artwork path. Images load with the device's token,
 * as the page and the server have different origins; each address names one image forever.
 */
export function useArt(path: string | undefined): string | undefined {
  const model = useModel();
  const { server, token } = useModelState();
  const url = serverUrl(server?.base, path);
  const { data } = useQuery({
    queryKey: ["art", url],
    enabled: !!url && !!token,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => {
      const req = new Request(url!, { headers: { Authorization: `Bearer ${token}` } });
      const res = await (model.platform.fetch ?? fetch)(req);
      if (!res.ok) throw new Error(`Artwork answered ${res.status}`);
      return URL.createObjectURL(await res.blob());
    },
  });
  return url && data;
}

/** Pushes the player for what t plays, alone when t says so. */
export function usePlay() {
  const model = useModel();
  const nav = useNav();
  return (t: Pick<TileData, "play" | "alone">) =>
    playRoute(model.viewer, t)
      .then((params) => params && nav.push("player", params))
      .catch((e) => console.error("Couldn’t play it.", e));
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

/** Calls fn each time the screens pushed over this one are all popped again. */
export function useOnReturn(fn: () => void) {
  const depth = useNav().stack.length;
  const mine = useRef(depth);
  const deepest = useRef(depth);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    if (depth > deepest.current) deepest.current = depth;
    else if (depth === mine.current && deepest.current > depth) {
      deepest.current = depth;
      fnRef.current();
    }
  }, [depth]);
}

/** Refetches the queries under key on returning to the screen, as from the player. */
export function useFreshOnReturn(key: unknown[]) {
  const qc = useQueryClient();
  useOnReturn(() => void qc.invalidateQueries({ queryKey: key }));
}

export function Art({ path, className }: { path?: string; className?: string }) {
  const src = useArt(path);
  return (
    <div className={className ?? "art"}>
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

export function Tile({ tile, wide }: { tile: TileData; wide?: boolean }) {
  const nav = useNav();
  const play = usePlay();
  const ref = usePlayKey<HTMLButtonElement>(tile.play && (() => play(tile)));
  const { open } = tile;
  const watched = (tile.step ?? 0) >= 100;
  return (
    <button
      ref={ref}
      className={wide ? "tile wide" : "tile"}
      data-focusable
      data-testid={`tile-${tile.id}`}
      aria-label={tile.title}
      onClick={() => open && nav.push(open.name, open.params)}
    >
      <div className="tile-art">
        <Art path={tile.art} />
        <WatchMark step={tile.step} />
        {watched ? null : <Bar fraction={tile.fraction} />}
      </div>
      <span className="tile-title">{tile.title}</span>
      {tile.line ? <span className="tile-line">{tile.line}</span> : null}
    </button>
  );
}

/** A titled row of tiles that keeps its place, scrolling sideways. */
export function TileRow(p: {
  title: string;
  tiles: TileData[];
  wide?: boolean;
  testid?: string;
  children?: ReactNode;
}) {
  return (
    <section className="tile-row" data-testid={p.testid} aria-label={p.title}>
      <h2 className="row-title">{p.title}</h2>
      <div className="strip" data-section>
        {p.tiles.map((t) => (
          <Tile key={t.id} tile={t} wide={p.wide} />
        ))}
        {p.children}
      </div>
    </section>
  );
}

/** A grid of poster tiles that keeps its place. */
export function TileGrid({ tiles }: { tiles: TileData[] }) {
  return (
    <div className="grid" data-section>
      {tiles.map((t) => (
        <Tile key={t.id} tile={t} />
      ))}
    </div>
  );
}
