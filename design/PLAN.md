# Plan: promote mock D to the real app

Branch `design/redesign`, merged to `main` only after the owner approves the running app. Mock: `design/mocks/d/`. Identity: `design/IDENTITY.md`. Product truth: `PRODUCT.md`.

## Decisions already made
- Look: mock D (yellow frame, white window, centred hero with the walking crab, colour-top cards, verdict pill, ink primary buttons, dark mode).
- Stickers: the owner's 32-pose sheets; walker in the hero, two peeks (desktop), ~1 in 5 cards carries one (left of the coloured top, deterministic per job, mood by verdict). No filler cells.
- Applied moment (new request): slower confetti plus a playful animation on the card itself (see Phase 6).
- Old UI stays reachable as **v1** (see Phase 0).

## Phase 0: keep v1 (the current UI), switchable
- Move today's UI untouched into `web/src/v1/` (App, JobCard, FilterBar, Header, Fireworks, its CSS scoped under `.v1`).
- Entry picks the UI: `?ui=v1` or the saved choice (`localStorage jh-ui`); default is the new UI. A small "Classic view" link in the new footer and "New look" link in v1 switch and remember.
- v1 keeps working data/logic (same utils), gets only bug fixes (dark-mode contrast), no new features.
- Shared, not duplicated: `utils/*`, `types`, `data/*`, `lib/prep`. Both UIs read the same localStorage keys, so applied/hidden/thumbs carry across.
- Acceptance: `?ui=v1` renders the old board; switching keeps applied and hidden state; one bundle, v1 lazy-loaded.

## Phase 1: tests first (node:test, existing pattern in `web/src/**/*.test.mts`)
- `stickers.test.mts`: `stickerFor(job, verdict)` is deterministic, ~20% density over a fixed list, never two within 3 cards, mood pool by verdict, never angry/crying poses.
- `paging.test.mts`: page slices, "show N more" counts, resets when filters change.
- `tint.test.mts`: card top colour stable per company, never a verdict colour.
- `sort.test.mts`: default sort is best fit; ties keep date order.

## Phase 2: foundations
- Tokens in `index.css` `@theme`: pastel palette (sun, gum, mint, sky, lilac, peach, aqua, lime), ink/soft/line, light + dark (pastel card faces fixed in both), radii, shadows. Replace the old warm-paper tokens for the new UI only (v1 scoped).
- Fonts: self-host Bricolage Grotesque + Figtree (woff2 in `public/fonts`), remove Fredoka from the new UI, `font-display: swap`, preload the display face.
- Default sort = best fit (fixes the "47 strong buried under 313 weak" finding). Contrast: soft text >= 4.5:1.
- Stickers as assets: 32 PNGs to WebP at 2x display size (target < 25 KB each), imported through Vite (`import.meta.glob`, hashed), lazy-loaded; `stickers.ts` maps pose ids to moods.

## Phase 3: shell
- `Frame` (yellow page, white window, dark variant), `Header` (logo sticker 01, nav pills, theme toggle, Auto-fill, mobile nav row), real routes stay the app's current panels (Board, Applied, Hidden, Activity) as tabs, no new pages.
- `Hero`: headline, `Hopper` walker component (GSAP in `useEffect` with `gsap.context` + cleanup, StrictMode-safe, pauses when the tab or hero is hidden, reduced-motion = static, reads width on resize), two edge peeks on desktop only.
- Acceptance: no console errors, hero <= ~420px at 1440 so the first card row shows its actions.

## Phase 4: board
- `FilterBar` as chips ("Best fit first", Strong only, Pay stated, Remote ...) wired to the existing `filters` state and `filterRules`; "Left out by" chips become real buttons (rejected, hidden companies with restore); mobile: filters in one scrolling row and a "Filters (n)" sheet for the rest.
- `JobCard`: colour top + white logo tile (`CompanyMark`), 44px hide button, score + verdict pill, title, chips (pay, workplace, years via `cardFacts`), age, actions: thumbs, Details (existing expand), Mark applied. Existing behaviours kept: Auto-fill/prep states, calibration ask, group members, new badge.
- Paging: 9 at a time with "Show N more" (replaces rendering ~400 cards, cuts the 31k-node page); `useFlipList` kept or replaced by CSS if it fights paging.
- Escaping: React only, no HTML strings.

## Phase 5: states and polish
- Empty, loading (`LoadingBoard`), error and "everything filtered out" states with a sticker each (in the empty state area only).
- Keyboard focus rings, `aria-pressed` on thumbs, labels on icon buttons, hit areas >= 44px.
- Dark mode pass on every component; phone pass at 390 and 680.

## Phase 6: the "I applied" moment (the owner's ask)
Triggered by **Mark applied** and by confirming the "did you apply?" toast. Total ~2.8 s, never blocks input.
1. Press: button squishes, label morphs to "Applied" with a drawn check (SVG stroke).
2. Colour wash: the card top floods bubblegum then settles to the applied tone, as a circle expanding from the button (clip-path), 600 ms.
3. Card play: a springy lift + wiggle (rotate -2, 2, 0); the card sticker swaps to a celebrating pose and hops. (No "DONE!" stamp: owner found it exaggerated.)
4. Slow confetti: `canvas-confetti` from the card's centre in 3 soft waves 400 ms apart, `startVelocity` ~22, `gravity` ~0.45, `ticks` ~320, pastel palette plus round and square shapes; a few drifting hearts.
5. Undo reverses the colours with no confetti. Reduced motion: colour change only.
- Tuned live with the owner (speed, colours) before merge; durations live in one constants file.

## Definition of done for EVERY phase (owner requirement)
- Before changing anything: load `/jobhopper-practices` (tests first, small commits, gates, Playwright, review pair, docs).
- At the end of each phase: run `/impeccable` (detect on the changed files + finish review of the rendered result in light, dark and phone), fix what it finds, and report findings as fixed / skipped / recorded.
- Then the review pair (ponytail-review + caveman-review as parallel subagents), the gates, a commit, and a status line in the plan doc.

## Phase 7: verify and ship
- Gates every phase: `npm test`, `cd web && npm run lint && npm run build`.
- Playwright against real data: board counts equal `jobs.json`; default sort; paging; hide/restore; applied persists; v1 switch; light/dark; 1440, 680, 390; no console errors; no horizontal overflow; sticker never overlaps logo or hide button.
- Impeccable: `detect` on changed files, finish reviewer, fix; `impeccable document` writes DESIGN.md from the shipped UI.
- Review pair as subagents after each large phase (ponytail-review, caveman-review); fixes applied and reported.
- Docs: `docs/ARCHITECTURE.md` (UI structure, v1 switch, assets), this plan, the claude.ai plan doc.
- Merge: PR from `design/redesign`, small commits per phase, deploy via the normal Pages workflow after merge; v1 stays one click away until the owner retires it.

## Risks
- Page weight: 32 stickers + logos; budget < 400 KB of stickers on first load (lazy, WebP).
- `useFlipList` and paging interplay; confetti/GSAP lifecycle under StrictMode.
- Two UIs doubling CSS: v1 styles scoped so they cannot leak.
- Privacy gap (judge reasoning in the public snapshot) is unchanged and still deferred.

## Out of scope
Alerts, "exclude viewed jobs", company view, pay-disclosed filter work: stay on the plan doc backlog.

## Status (2026-12-11)
Phases 0 to 6 are built on `design/redesign`, each with its review pair and fixes. Phase 7: gates green, real-data Playwright
suite passes (chip counts equal `jobs.json`, default best-fit order, 9-per-page, applied persists, hide/undo, v1 switch,
no overflow or console errors at 1440/680/390 in light and dark), Impeccable finish review and DESIGN.md run, docs updated.
Open: the PR to `main`; v1 stays one click away until the owner retires it.
