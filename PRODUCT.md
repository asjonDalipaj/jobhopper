# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
One person (the owner), job-hunting daily as a software engineer in Italy, Spain and the Netherlands. Opens the board to see the strongest fresh roles, then applies, dismisses or hides a company in a click or two. The public Pages site is a viewer for the owner's own snapshot, not a product for strangers.

## Product Purpose
JobHopper scans ~540 employers' public ATS boards, judges each posting against a private profile with an LLM, and publishes a ranked snapshot. Success: the best-fit roles are found within seconds of opening the page, and nothing strong is missed.

## Positioning
Local-first and private: profile and CV never leave the owner's machine; the judge ranks by personal fit (score, verdict, reasoning), not by keyword or recency.

## Operating Context
Static React/Vite site on Cloudflare Pages fed by a scheduled GitHub Action every ~3 hours; a local CLI/UI (`npm run ui`) for applying and auto-fill. About 400 open roles at a time; 47 strong, 18 applied at last count. Per-device state (applied, hidden companies, thumbs) lives in localStorage.

## Capabilities and Constraints
- Verdicts: strong, fair, weak, applied. Fit score 0-100. Pay, workplace type, experience years, skills, posting age are shown on cards.
- Actions: apply/mark applied, hide company (with undo), thumbs up/down, details.
- "Left out by" chips explain which filters hide roles; default sort should be best fit.
- Page is heavy (~31k DOM nodes): paging or virtualization is required.
- The repo and site are public; the profile is private. Judge reasoning is shown on cards (known privacy gap, deferred).
- Explicitly undecided: alerts (postponed); "exclude viewed jobs" is NOT wanted.

## Brand Commitments
- Name: JobHopper. Existing mark: a hermit crab with a briefcase shell (`web/public/jobhopper-mark.svg`).
- Binding from the owner: playful and colourful ("confetti"), pastel, clean, minimal clutter, still functional and professional, easy to use. The mascot is the owner's own hermit-crab sticker sheet (`design/mocks/shared/crabs/`, 16 poses). It walks slowly in the hero (GSAP). Sprinkled minimally: stickers on about 1 in 5 cards, inside the coloured top band, left side only, deterministic per job, mood by verdict (never angry or crying), never over the logo, hide button or text; two peeks beside the hero headline on desktop (hidden below 960px). No stickers replace grid cells (owner decision, supersedes hero-only). No "fresh from 540 employers" or "new strong matches since yesterday" hero text. Leave the CV header location line alone.

## Evidence on Hand
Real snapshot at `.jobhopper/exports/jobs.json` and logos in `.jobhopper/exports/logos/`. No testimonials or external metrics exist; do not invent any.

## Product Principles
1. Best fit first: ranking, not recency, leads.
2. One glance, one click: every card answers "is it good, is it fresh, what do I do".
3. Explain what is hidden (filters, hidden companies) instead of silently dropping rows.
4. Personality lives in the hero and in feedback moments, never in the way of scanning.
5. Private by default.

## Accessibility & Inclusion
Body text contrast at least 4.5:1 in light and dark; motion respects `prefers-reduced-motion`; icon-only buttons carry aria-labels.
