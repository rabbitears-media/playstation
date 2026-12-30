// Search: the on-screen keyboard and what matches the typed text, asked once typing pauses.
// Whatever plays from here plays alone.
import { SEARCH_DEBOUNCE_MS } from "@rabbit-ears/core/copy";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { search, UNAVAILABLE } from "../../app/search";
import { Keyboard } from "../keyboard";
import { useModel, useModelState } from "../model-context";
import { useShown, type Params } from "../nav";
import { TileGrid } from "../tiles";
import "./search.css";

export function Search(_: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const shown = useShown();
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const found = useQuery({
    queryKey: ["search", profileId, q],
    queryFn: ({ signal }) => search(model.viewerFor(signal), q),
    enabled: !!q && shown,
  });
  return (
    <div className="search" data-testid="search">
      <div className="search-entry">
        <div className="entry">{text || <span className="placeholder">Movies and shows</span>}</div>
        <Keyboard value={text} onChange={setText} label="Search" />
      </div>
      <div className="search-results" aria-live="polite" data-scroll>
        {!q ? null : found.isPending ? (
          <p className="note">Searching…</p>
        ) : found.isError ? (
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
