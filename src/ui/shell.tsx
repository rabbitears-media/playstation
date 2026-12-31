// Browsing: the top bar of tabs over the tab's screen, and screens pushed over
// both. Focusing a tab shows it; up from a tab's first row reaches the bar.
// Back pops a pushed screen, and from a tab returns to Who's watching. Every pushed screen stays
// mounted, hidden under the one above, so Back finds it as it was.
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
  // Unread libraries leave their tabs in, whose own reads then say what failed.
  const tabs = TABS.filter((t) => !t.library || libraries.isLoadingError || kinds.has(t.library));
  const current = TABS.find((t) => t.key === tab)!;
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
              // Focus lost in a tab comes back to its tab, not to the first, which would switch.
              data-autofocus={t.key === tab || undefined}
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
      {stack.map((route, i) => {
        const Pushed = ROUTES[route.name];
        const covered = i < stack.length - 1;
        return (
          <div key={i} hidden={covered}>
            <Shown value={!covered && !held}>
              <Pushed params={route.params} />
            </Shown>
          </div>
        );
      })}
    </>
  );
}
