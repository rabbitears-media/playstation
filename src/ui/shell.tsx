// Browsing: the top bar of tabs over the tab's screen, and screens pushed over
// both. Focusing a tab shows it; up from a tab's first row reaches the bar.
// Back pops a pushed screen, and from a tab returns to Who's watching.
import { ok, paged } from "@rabbit-ears/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { focusFirst } from "./focus";
import { useAction } from "./input";
import { useModel, useModelState } from "./model-context";
import { NavProvider, Shown, useNavActions, useNavState } from "./nav";
import { ROUTES, TABS } from "./routes";

export function Shell() {
  return (
    <NavProvider>
      <Stack />
    </NavProvider>
  );
}

function Stack() {
  const model = useModel();
  const { profileId } = useModelState();
  const nav = useNavActions();
  const { stack, held } = useNavState();
  const [tab, setTab] = useState(TABS[0].key);
  const top = stack[stack.length - 1];
  const shown = !top && !held;
  useAction((a) => {
    if (a !== "back") return false;
    if (!nav.pop()) model.switchProfile();
    return true;
  });
  const libraries = useQuery({
    queryKey: ["libraries", profileId],
    queryFn: ({ signal }) => {
      const { api } = model.viewerFor(signal);
      return paged((offset) =>
        ok(api.GET("/libraries", { params: { query: { limit: 200, offset } } })),
      );
    },
    enabled: shown,
  });
  const kinds = new Set<string>((libraries.data ?? []).map((l) => l.kind));
  const tabs = TABS.filter((t) => !t.library || kinds.has(t.library));
  const current = TABS.find((t) => t.key === tab)!;
  const Pushed = top && ROUTES[top.name];
  // Focus lands on the screen once it has something to focus.
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) focusFirst();
  });
  return (
    <>
      <div className="browse" hidden={!!top} data-layer>
        <nav className="tabs" aria-label="Browse" data-section>
          {tabs.map((t) => (
            <button
              key={t.key}
              className="tab"
              data-focusable
              data-testid={`tab-${t.key}`}
              aria-current={t.key === tab ? "page" : undefined}
              onFocus={() => setTab(t.key)}
              onClick={() => setTab(t.key)}
            >
              {t.title}
            </button>
          ))}
        </nav>
        <main className="tab-content">
          <Shown value={shown}>
            <current.screen
              key={current.key}
              params={current.library ? { kind: current.library } : {}}
            />
          </Shown>
        </main>
      </div>
      <Shown value={!held}>{Pushed && <Pushed key={stack.length} params={top.params} />}</Shown>
    </>
  );
}
