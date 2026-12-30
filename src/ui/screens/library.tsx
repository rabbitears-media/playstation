// The TV or Movies tab: the library's titles as a grid of posters, newest first.
import { TRY_AGAIN } from "@rabbit-ears/core/copy";
import { useQuery } from "@tanstack/react-query";
import { libraryTiles, readLibrary, type LibraryKind } from "../../app/library";
import { useModel, useModelState } from "../model-context";
import { useShown, type Params } from "../nav";
import { TileGrid } from "../tiles";
import "./library.css";

export function Library({ params }: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const kind = params.kind as LibraryKind;
  const library = useQuery({
    queryKey: ["library", kind, profileId],
    queryFn: ({ signal }) => readLibrary(model.viewerFor(signal), kind),
    enabled: useShown(),
  });
  const tiles = library.data ? libraryTiles(library.data) : [];
  return (
    <div className="library" data-testid="library" data-scroll>
      {library.isPending ? (
        <p className="note">Loading…</p>
      ) : library.isError ? (
        <>
          <p className="note">{kind === "tv" ? "TV" : "Movies"} isn’t available right now.</p>
          <button className="button retry" data-focusable onClick={() => library.refetch()}>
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
