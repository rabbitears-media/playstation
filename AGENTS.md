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
