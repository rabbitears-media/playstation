# Rabbit Ears for PlayStation
The PlayStation app for [Rabbit Ears](https://github.com/rabbitears-media/server),
a self-hosted open-source media server. It is for anyone who runs a Rabbit Ears
server or is invited to one. It is built for PlayStation's web-based media app
runtime, which needs Sony's approval and SDK; until then it runs in a browser
for development and tests.

------------------------------------------------------------------------
## How It Works
- A TV web app in React and TypeScript, built by Vite, laid out at 1920x1080
  and driven by a controller's D-pad.
- The app talks only to a Rabbit Ears server, through its REST API, using the
  server's JavaScript core package, `@rabbit-ears/core`: the typed API client
  generated from the server's spec, and the domain logic every JavaScript
  client shares. The app may assume the API of that package's version, the
  server release it is built against.
- `make core VERSION=<v>` pins that release's core package and replaces
  `openapi.yaml`, `test/resources/watch-step.json` and
  `test/resources/possessive.json` with the release's spec, watch-step
  cases and possessive cases; a unit test fails when the spec's version and
  the core package's differ. A name's possessive comes only from core's
  `possessive()`, which ESLint enforces.
- `src/platform/platform.ts` is the seam between the app and the device:
  input as actions, key-value storage, playback and lifecycle.
  `src/platform/browser.ts` implements it in a browser: the keyboard and a
  standard-mapping gamepad, `localStorage`, and the server's streams through
  hls.js over Media Source Extensions. The adapter for PlayStation's own
  runtime needs Sony's SDK, which is under NDA, and is not in this
  repository.
- The server answers cross-origin requests only on its stream paths, so a
  browser blocks the app's API calls to a server on another origin. The
  smoke tests and screenshots run Chrome with web security off, as a
  packaged app's runtime is expected to allow; whether PlayStation's does
  is unknown until the SDK is at hand.
- Focus moves over the DOM (`src/ui/focus.ts`): a direction moves to the
  nearest `data-focusable` element that way within the top `data-layer`, and
  a `data-section` hands focus back to the child last focused in it.
- `make smoke` runs the Playwright tests in `e2e/` in Google Chrome on the
  app `vite preview` serves, driving it by key presses only, with the demo
  server that `.envrc.local` names; a run signs the TV and its own adult
  sign-in out and puts back the watch states it changed. `make screenshots`
  writes the TV store screenshots to `screenshots/tv/` the same way: `01`,
  `02`, `03` and `05` of the numbering the other clients' sets share.
- The version is `M.m.N`: `M.m` from `package.json`'s `version`, which only
  the owner raises, and `N`, the commit count, which the build stamps and
  never commits.
- `make build` writes the app to `build/app/` and zips it as
  `build/rabbit-ears-playstation.zip`.
- `make deploy` tags `origin/main` `v<M.m.N>` once CI is green there. The
  tag's release job builds and attaches `rabbit-ears-playstation-<tag>.zip`
  to the GitHub release, with the `changelog-playstation.json` changes since
  the previous tag as its notes.

------------------------------------------------------------------------
## Requirements
- macOS or Linux with `make`, Node 24, `curl`, `jq` and `zip`.
- `make smoke` and `make screenshots`: Google Chrome, and the demo server's
  address and adult in `.envrc.local` (see `.envrc.local.sample`).
- `make deploy`: `gh`, signed in.
- `make deps` installs the rest.

------------------------------------------------------------------------
## Repository
- `src/platform/` the platform seam and the browser adapter.
- `src/app/` models: server, sign-in, profiles, Home, libraries, detail
  pages, Search and playback.
- `src/ui/` the D-pad shell, focus, input, the on-screen keyboard and the
  screens.
- `e2e/` Playwright smoke tests and their helpers.
- `test/` the spec's pin check, the possessive cases and lint rule, the
  server's watch-step and possessive cases, and its recorded answers in
  `test/contract/`.
- `scripts/` release tooling.


------------------------------------------------------------------------
*End of README*
