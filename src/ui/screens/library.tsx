// The TV or Movies tab: the library's titles as a grid of posters, newest first.
import { TRY_AGAIN } from "@rabbit-ears/core/copy";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { libraryTiles, readTitles, type LibraryKind } from "../../app/library";
import { useModel, useModelState } from "../model-context";
import { useShown, type Params } from "../nav";
import { movieStatesQuery, progressQuery, TileGrid, WHOLE_SET_STALE_MS } from "../tiles";
import "./library.css";

export function Library({ params }: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const shown = useShown();
  const kind = params.kind as LibraryKind;
  const tv = kind === "tv";
  const titles = useQuery({
    queryKey: ["library", kind, profileId],
    queryFn: ({ signal }) => readTitles(model.viewerFor(signal), kind),
    staleTime: WHOLE_SET_STALE_MS,
    enabled: shown,
  });
  const progress = useQuery({ ...progressQuery(model, profileId), enabled: shown && tv });
  const states = useQuery({ ...movieStatesQuery(model, profileId), enabled: shown && !tv });
  const reads = [titles, tv ? progress : states];
  const tiles = useMemo(
    () =>
      libraryTiles(titles.data ?? [], tv ? { progress: progress.data } : { states: states.data }),
    [titles.data, tv, progress.data, states.data],
  );
  return (
    <div className="library" data-testid="library" data-scroll>
      {reads.some((r) => r.isPending) ? (
        <p className="note">Loading…</p>
      ) : reads.some((r) => r.isLoadingError) ? (
        <>
          <p className="note">{kind === "tv" ? "TV" : "Movies"} isn’t available right now.</p>
          <button
            className="button retry"
            data-focusable
            onClick={() => reads.forEach((r) => r.isLoadingError && r.refetch())}
          >
            {TRY_AGAIN}
          </button>
        </>
      ) : tiles.length ? (
        <TileGrid tiles={tiles} />
      ) : (
        <p className="note">{kind === "tv" ? "No shows yet." : "No movies yet."}</p>
      )}
    </div>
  );
}
