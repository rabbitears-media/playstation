@~/.agents/instructions/agents.md
@./README.md
@../server/AGENTS.md

- Red-green: write the failing test first, then the minimum code. Judge
  coverage by the defects caught at seams: the API boundary, faked at the
  `fetch` that `createApi` takes, and the platform adapter.
- Comments explain intent, invariants and side effects of non-obvious code.
  Never what the code does, never history or rationale.
- No Markdown beyond `README.md` and `AGENTS.md`. No ADRs, no decision logs.
- Never edit `openapi.yaml` or `test/resources/` by hand; `make core` writes
  them from the core package's server release.
- The app may assume the API of the core package's version, which
  `openapi.yaml`'s `info.version` repeats.
- Every Rabbit Ears client matches the others in form and function; take UI
  copy from the Fire TV app (`../vega`) and API use from the web client
  (`../server/web/apps/client`). Shared logic comes from `@rabbit-ears/core`;
  never copy it.
- Every focusable element carries `data-focusable`, a screen's root
  `data-layer`; the Playwright tests find screens and tiles by `data-testid`.
- Only the owner raises `M.m`, in `package.json`'s `version`; the build
  number is stamped by the build and never committed.
- Store temporal values as UTC instants.
- Client/server compatibility, as `../server/AGENTS.md` defines it:
  - Tolerate what a newer server adds: unknown fields are ignored, and an
    unknown enum value reads as unknown or leaves its element out. An
    absent optional field means its documented default.
  - Send something new only to a server whose `Health.features` lists it:
    `hasFeature` in `src/app/features.ts`, which declares each feature with
    the server release that introduced it. Gate by a field's presence or by
    `features`, never by version; `SERVER_FLOOR` is the only comparison.
  - A field that can't be read turns off only what needs it and is reported
    through `Model.reporter`. Launch and sign-in need only a `Me` with one
    usable profile; they never fail, sign out or show a global error for
    more.
  - `test/contract/` holds the server's recorded answers, never edited by
    hand: `0.60.0`, the oldest server supported, and `current` and `future`
    from the `rabbit-ears-contract-fixtures-v<version>.tar.gz` a server
    release attaches (`make -C server fixtures` in a server checkout records
    the same). `test/contract.test.tsx` reads each set through the app.
    When `SERVER_FLOOR` rises, the floor's set is replaced with one recorded
    from that server release.
