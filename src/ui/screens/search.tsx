// Search: the on-screen keyboard and what matches the typed text, asked once typing pauses.
// Whatever plays from here plays alone.
import { SEARCH_DEBOUNCE_MS } from "@rabbit-ears/core/copy";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { search, UNAVAILABLE } from "../../app/search";
import { Keyboard } from "../keyboard";
import { useModel, useModelState } from "../model-context";
import { useShown, type Params } from "../nav";
import { filtersWatching, progressQuery, statesQuery, TileGrid } from "../tiles";
import "./search.css";

/** The typed text, its entry box and the keyboard; reports the query once typing pauses. */
function Entry({ onQuery }: { onQuery: (q: string) => void }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => onQuery(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, onQuery]);
  return (
    <div className="search-entry">
      <div className="entry">{text || <span className="placeholder">Movies and shows</span>}</div>
      <Keyboard value={text} onChange={setText} label="Search" />
    </div>
  );
}

export function Search(_: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const [q, setQ] = useState("");
  const shown = useShown();
  const queries = useQueryClient();
  const found = useQuery({
    queryKey: ["search", profileId, q],
    // A server that filters marks reads only the hits'; any other the marks the tabs read, reused
    // while fresh.
    queryFn: ({ signal }) =>
      search(
        model.viewerFor(signal),
        q,
        filtersWatching(model)
          ? undefined
          : {
              states: () => queries.fetchQuery(statesQuery(model, profileId)),
              progress: () => queries.fetchQuery(progressQuery(model, profileId)),
            },
      ),
    enabled: !!q && shown,
  });
  return (
    <div className="search" data-testid="search">
      <Entry onQuery={setQ} />
      <div className="search-results" aria-live="polite" data-scroll>
        {!q ? null : found.isPending ? (
          <p className="note">Searching…</p>
        ) : found.isLoadingError ? (
          <p className="note">{UNAVAILABLE}</p>
        ) : !found.data.length ? (
          <p className="note">{`Nothing matches “${q}”.`}</p>
        ) : (
          found.data.map((s) => (
            <section key={s.key} aria-label={s.title}>
              <h2 className="row-title">{s.title}</h2>
              <TileGrid tiles={s.tiles} />
            </section>
          ))
        )}
      </div>
    </div>
  );
}
