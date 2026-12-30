// Every screen the shell shows, by tab and by pushed route name.
//
// Pushed routes and their params, every id a canonical UUID string:
// - detail {id, alone?, playlist?, n?, collection?}: a movie, show, episode or
//   video's page; its Play passes alone and the container on to the player.
// - season {id, alone?}: a season's page, its episodes listed.
// - player {id, from?, alone?, playlist?, n?, collection?, edition?}: plays item id,
//   in edition when given, else the edition its resume position belongs to, which the
//   player asks the server for. edition "default" says the resume position is in the
//   default edition; a caller that has read the watch state passes it.
//   from "resume" starts at the profile's resume position, else from the
//   start; alone "1" (from Search) plays only that item, with no Up next of
//   any kind. playlist with n, its play-order row, or collection plays the
//   item in that container, which moves the profile's progress through it.
import type { ComponentType } from "react";
import type { Params } from "./nav";
import { Detail, Season } from "./screens/detail";
import { Home } from "./screens/home";
import { Library } from "./screens/library";
import { Player } from "./screens/player";
import { Search } from "./screens/search";

type Screen = ComponentType<{ params: Params }>;

export interface Tab {
  key: string;
  title: string;
  /** The library kind the tab lists, passed as params.kind; it shows only when the household has one. */
  library?: "tv" | "movies";
  screen: Screen;
}

/** The top bar, in order, as on the other TV clients. */
export const TABS: Tab[] = [
  { key: "home", title: "Home", screen: Home },
  { key: "tv", title: "TV", library: "tv", screen: Library },
  { key: "movies", title: "Movies", library: "movies", screen: Library },
  { key: "search", title: "Search", screen: Search },
];

export const ROUTES: Record<string, Screen> = {
  detail: Detail,
  season: Season,
  player: Player,
};
