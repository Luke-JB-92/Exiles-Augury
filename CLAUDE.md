# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Exile's Augury: a read-only desktop coach for Path of Exile 2. It compares the user's character with a guide (one stage per level band), ranks the next activities and gear slots, and gives a verdict (EQUIP / SELL / SALVAGE / CRAFT) for items copied in game with Ctrl+C. Owner: Lukas. Full history and decisions: `docs/HANDOVER.md` and `docs/BUILD_NOTES.md`.

Renamed from Exile Sherpa on 17 Dec 2026 (another PoE tool had the name first). Internal names keep "sherpa" on purpose: the `@exile-sherpa/*` packages, `SHERPA_*` env vars, `sherpa:*` IPC, the app id `app.exilesherpa.desktop` (needed so 0.13 installs update in place).

## Hard rules (from Lukas, never break)

- Read-only. No automated mouse or keyboard input. No reading game memory or game files: only `Client.txt` and the clipboard. No GGG API. No scraping maxroll.gg (the user exports `.build` / PoB files himself and imports them). One kind of write is allowed (Lukas, 17 Dec 2026; one file per guide since 20 Dec 2026): `ExilesAugury - <guide>.filter` in the game's filter folder, only when the loot filter is on.
- Never touch PoE2 itself (no clicks or typing into the game, also not with computer use). Lukas does the in-game steps.
- Don't copy code under GPL/AGPL or with an unclear licence. LGPL libraries shipped unmodified as separate, replaceable files are OK (Lukas, 14 Dec 2026; libuiohook via uiohook-napi). MIT data is fine when credited in `THIRD_PARTY_NOTICES.md` and in `ATTRIBUTION` (`packages/data/src/index.ts`).
- Never present the app as official: keep "Not affiliated with or endorsed by Grinding Gear Games" in the main window footer and in Settings > About. The overlay card has no "fan-made" tag.
- Licence: AGPL-3.0-or-later.
- `signAndEditExecutable` is `true` (Lukas, 15 Dec 2026: gives the .exe the logo). No code-signing certificate.
- On unattended runs: don't stop to ask; pick the most reasonable option, write it down in `docs/BUILD_NOTES.md` (Assumptions) and keep going.

## Commands

pnpm workspace (pnpm 10.28 via `packageManager`), Node 22+ (24 works), TypeScript strict, Vitest.

```powershell
pnpm install
pnpm test                                   # all Vitest suites (root vitest.config.ts)
pnpm vitest run packages/core/test/rank.test.ts      # one file
pnpm vitest run -t "picks the stage"                 # one test by name
pnpm typecheck                              # tsc for core, data and desktop (no lint step exists)
pnpm build                                  # apps/desktop/dist (esbuild main+preload, Vite renderer)
pnpm --filter @exile-sherpa/desktop start   # run Electron from dist (build first)
pnpm dist:win                               # apps/desktop/release: Exiles-Augury-Setup-<ver>.exe and Exiles-Augury-<ver>-win-x64.zip
```

Desktop env vars: `SHERPA_DEMO=1` (load demo data), `SHERPA_USER_DATA=<dir>` (separate state folder; the loot filter is written under it too, never into the real game folder), `SHERPA_SCREENSHOT=<file.png>` (capture window and exit; exit code 2 if the renderer logged errors), `SHERPA_TAB=coach|craft|tree|guide|filter|settings|overlay|pill|mark` (`filter:early|late|maps|lateMaps` picks the loot filter preview's lever position), `SHERPA_SELFTEST_CLIPBOARD=1`, `SHERPA_DEMO_TREE=1` (with `SHERPA_DEMO`: synthetic passive path for the Tree tab), `SHERPA_DEMO_ITEM=<file>` (with `SHERPA_DEMO`: copy this item text instead of the demo ring), `SHERPA_SIZE=WxH` (window size; with `SHERPA_TAB=overlay` or `pill` it shows that window at that size). README screenshots: demo data, `offline: true` and a non-existent `clientTxtPath` in a scratch `SHERPA_USER_DATA` state, so no character name shows. Use `SHERPA_DEMO=1 SHERPA_SCREENSHOT=...` to verify UI changes with no console errors.

Logo change: from `apps/desktop`, `node ../../scripts/render-logo.cjs branding/logo.svg build-resources`, then copy `icon-512.png` to `icon.png`.

## Architecture

Three packages, data flows one way: `data` + `core` are pure, `apps/desktop` owns all I/O.

- **`packages/core`** (no I/O): `pob.ts` decodes PoB codes (base64url → zlib via fflate → XML via fast-xml-parser) into a `Build`; `itemText.ts` parses Ctrl+C text into an `Item`; `mods.ts` normalises mod text to a `template` (numbers → `#`, "reduced" → "increased" with negated values) and maps templates to `StatKey`s — templates are the join key across the whole app (item comparison, trade stat ids, guide targets). `rank.ts` `detectGaps` produces tiered gaps (1 survival, 2 permanent bonuses, 3 core build, 4 gear target, 5 next stage) and `rank` groups gear gaps by slot into `Recommendation`s (max 3 per panel, score = size/cost). `verdict.ts` judges a copied item against the equipped item and the stage target. `jewel.ts` derives the build's jewel target (colour, 2 + 2 mods) from main-skill tags, weapon and defence type, since `.build` files never name jewels. `trade.ts` builds trade2 `?q=` URLs. `guide.ts` picks the stage: first stage whose level ≥ character level.
- **`packages/data`**: generated JSON (`generated/`, made by `scripts/*.py` from Path of Building PoE2 and Exiled Exchange 2, both MIT) for tree ascendancy nodes (numeric PoB ids), item bases, trade stat ids keyed by mod template, campaign bonuses; `ninja.ts` is the cached, rate-limited poe.ninja price client.
- **`apps/desktop`**: `main/engine.ts` is the whole app state machine, Electron-free so it is unit-tested (`apps/desktop/test/engine.test.ts`). It holds `Persisted` (settings, guide, character code), turns everything into one `ViewState` via `view()`, and handles `SherpaCommand`s. `main/main.ts` wires Electron: window, clipboard polling (400 ms; Electron 45 `clipboard.readText()` is a Promise), Client.txt tail (`logTail.ts`), global shortcut, persistence to `%APPDATA%\Exile's Augury\exile-sherpa-state.json`, demo loading. Renderer ↔ main is a single channel pair: `sherpa:state` (push full `ViewState`) and `sherpa:cmd` (`SherpaCommand` union in `shared/types.ts`); preload exposes `window.sherpa`. URLs opened from the renderer must pass `ALLOWED_URL` in `engine.ts`. Adding a feature usually means: new field in `ViewState` / new command in `shared/types.ts`, handled in `engine.ts`, rendered in `renderer/App.tsx`.
- **`test/e2e.test.ts`**: guide PoB codes + character code → both ranked panels → item verdict. Fixtures in `packages/core/test/fixtures` are synthetic (generated by `scripts/make-fixtures.mjs`); real guide fixtures (Maxroll `.build` files) stay local in `packages/core/test/fixtures/maxroll/` (gitignored; `test/maxroll.test.ts` skips without them).

## Current direction (v0.3)

- Guide input: Maxroll in-game planner `.build` files (JSON, one per stage) are the main guide source; PoB codes stay as a second source. Format and mapping: `docs/HANDOVER.md` section 7a.
- Look (since 0.16.0): an engraved star chart, the same on every tab and the overlay. Spec: `docs/design/grid-drafts/` (draft D, `node build.mjs` writes the pages). Colours, fonts and frames live in `renderer/theme.css`, the own SVG art in `renderer/art/` and `renderer/art.tsx` (no game art). Every tab starts with the stage path and the core-build bars; the gear grid scales with the window. Fonts: Marcellus (headings, numbers), Alegreya Sans (text), Marcellus SC (drop labels).
- Prices: a slot shows a hammer (sure craft, exact cost), a dice (rough chance per orb, "1 in N") or a coin (price to buy: live for uniques, typed in for rares, "?" when not looked up). Logic: `core/price.ts`, `slotPrice()` and `priceCheck()` in `engine.ts`.
- Overlay add-on: separate frameless, transparent, always-on-top, click-through window (pill + optional card), only shows text from the app. Rules in `docs/HANDOVER.md` section 6.
