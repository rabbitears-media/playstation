// Home: the server's rows for the profile in its order, Continue watching's first title as the
// hero. Fetched again on coming back from a pushed screen, as watching moves the rows.
import { CONTINUE_WATCHING, TRY_AGAIN } from "@rabbit-ears/core/copy";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { homeSections, readHome, type Hero as HeroData } from "../../app/home";
import { playerParams } from "../../app/play-key";
import { useAction } from "../input";
import { useModel, useModelState } from "../model-context";
import type { Params } from "../nav";
import { useNav } from "../nav";
import { Art, Bar, TileRow, useFreshOnReturn, usePlayer, usePlayKey } from "../tiles";
import "./home.css";

export function Home(_: { params: Params }) {
  const model = useModel();
  const { profileId } = useModelState();
  const key = ["home", profileId];
  const home = useQuery({ queryKey: key, queryFn: () => readHome(model.viewer) });
  useFreshOnReturn(key);
  const root = useRef<HTMLDivElement>(null);
  // Down from the tab bar lands on the hero's Resume, which sits off to the left of the bar.
  useAction((a) => {
    const resume = root.current?.querySelector<HTMLElement>(".hero [data-focusable]");
    if (a !== "down" || !resume || !document.activeElement?.closest(".tabs")) return false;
    resume.focus({ preventScroll: true });
    resume.scrollIntoView?.({ block: "nearest" });
    return true;
  });
  const sections = home.data ? homeSections(home.data) : [];
  return (
    <div className="home" data-testid="home" ref={root} data-scroll>
      {home.isPending ? (
        <p className="note">Loading…</p>
      ) : home.isError ? (
        <>
          <p className="note">Home isn’t available right now.</p>
          <button className="button retry" data-focusable onClick={() => home.refetch()}>
            {TRY_AGAIN}
          </button>
        </>
      ) : !sections.length ? (
        <p className="note">Nothing here yet. Add some media on your server.</p>
      ) : (
        sections.map((s) => (
          <div key={s.key} data-testid={`row-${s.kind}`}>
            {s.hero ? <Hero hero={s.hero} /> : null}
            {s.tiles.length ? <TileRow title={s.title} tiles={s.tiles} wide={s.wide} /> : null}
          </div>
        ))
      )}
    </div>
  );
}

/** The title in progress, large: Resume plays on from its place, Details opens its page. */
function Hero({ hero }: { hero: HeroData }) {
  const nav = useNav();
  const player = usePlayer();
  const resume = () =>
    player.now(playerParams({ id: hero.id, from: "resume", edition: hero.edition, in: hero.in }));
  const ref = usePlayKey<HTMLElement>(resume);
  const { open } = hero;
  return (
    <section className="hero" ref={ref} aria-label={CONTINUE_WATCHING}>
      <Art path={hero.art} className="art hero-art" />
      <div className="hero-copy">
        <p className="eyebrow">{CONTINUE_WATCHING}</p>
        <h1 className="hero-title">{hero.title}</h1>
        {hero.line ? <p className="hero-line">{hero.line}</p> : null}
        {hero.place ? <p className="hero-line">{hero.place}</p> : null}
        <div className="actions" data-section>
          <button className="button primary" data-focusable onClick={resume}>
            Resume
          </button>
          {open ? (
            <button
              className="button"
              data-focusable
              onClick={() => nav.push(open.name, open.params)}
            >
              Details
            </button>
          ) : null}
        </div>
      </div>
      <Bar fraction={hero.fraction} />
    </section>
  );
}
