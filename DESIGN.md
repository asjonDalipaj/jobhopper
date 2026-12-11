---
name: JobHopper
description: A confetti-pastel job board that ranks your best matches first and celebrates when you apply.
colors:
  ink: "#2b2230"
  ink-soft: "#5b5063"
  ink-faint: "#5f5568"
  sunshine: "#ffd23f"
  bubblegum: "#ff9ec4"
  mint: "#8de3c0"
  sky: "#9ad7ff"
  lilac: "#c9b8ff"
  peach: "#ffb88f"
  aqua: "#a9e7ef"
  lime: "#d6ef9b"
  surface: "#ffffff"
  surface-hover: "#faf7fd"
  surface-well: "#f3f0f8"
  line: "#ebe7f1"
  line-strong: "#d9d2e4"
  danger: "#b3261e"
  dark-canvas: "#2b2230"
  dark-surface: "#171320"
  dark-surface-hover: "#1f1a2a"
  dark-surface-well: "#241e2e"
  dark-line: "#2d2638"
  dark-line-strong: "#3d3449"
  dark-ink: "#f5f0fa"
  dark-ink-soft: "#b9aec4"
  dark-ink-faint: "#9a8fa6"
  dark-danger: "#ff9a9a"
typography:
  display-hero:
    fontFamily: "Bricolage Grotesque, ui-rounded, system-ui, sans-serif"
    fontSize: "clamp(38px, 6vw, 76px)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.035em"
  display-score:
    fontFamily: "Bricolage Grotesque, ui-rounded, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Bricolage Grotesque, ui-rounded, system-ui, sans-serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  wordmark:
    fontFamily: "Bricolage Grotesque, ui-rounded, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    letterSpacing: "-0.04em"
  body-lead:
    fontFamily: "Figtree, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "18px"
    fontWeight: 400
  body:
    fontFamily: "Figtree, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Figtree, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "12px"
    fontWeight: 700
  action:
    fontFamily: "Figtree, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "14px"
    fontWeight: 800
rounded:
  logo-tile: "18px"
  field: "16px"
  panel: "22px"
  card: "26px"
  pill: "9999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "16px"
  card-x: "20px"
  grid-gap: "20px"
  hit: "44px"
components:
  chip:
    backgroundColor: "{colors.surface-well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "44px"
  chip-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    height: "44px"
  pill-tag:
    backgroundColor: "{colors.surface-well}"
    textColor: "{colors.ink-soft}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  verdict-strong:
    backgroundColor: "{colors.mint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  verdict-fair:
    backgroundColor: "{colors.sunshine}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  verdict-weak:
    backgroundColor: "{colors.lilac}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  verdict-applied:
    backgroundColor: "{colors.bubblegum}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    height: "320px"
  card-top:
    backgroundColor: "{colors.peach}"
    textColor: "{colors.ink}"
    height: "112px"
  logo-tile:
    backgroundColor: "#ffffff"
    textColor: "{colors.ink}"
    rounded: "{rounded.logo-tile}"
    size: "60px"
  action-secondary:
    backgroundColor: "{colors.surface-well}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    height: "44px"
  action-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    height: "44px"
  action-applied:
    backgroundColor: "{colors.bubblegum}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    height: "44px"
  search-field:
    backgroundColor: "{colors.surface-well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "48px"
---

# Design System: JobHopper

## Overview

**Creative North Star: "The Confetti Board"**

A job board that celebrates the match. Colour is a party on the cards and a signal on the pills: the page is a sunshine-yellow ground, each card is a white sheet with a pastel top, and a small hermit-crab mascot, Hopper, turns up now and then. Personality lives in the hero and in feedback moments, never between the eye and the next role. Everything that has to be read (title, score, verdict, actions) sits on white or soft grey with dark ink; everything decorative sits in the card top.

The build is soft and round: pills for every control and tag, a 26px card, thick 2px borders in a pale lavender line, and a faint ambient shadow. Nothing is hard-edged, neon, corporate grey, or noisy. Dark mode keeps the same pastels and fixed dark ink on them; only the ground, sheets, and text flip.

**Key Characteristics:**
- Sunshine page ground (light) and deep aubergine ground (dark), white or near-black sheets on top.
- Pastel faces with fixed dark ink in both themes; the verdict is always spelled out, never colour alone.
- Pills everywhere: chips, tags, buttons, search fields.
- Bricolage Grotesque for display and numbers, Figtree for everything read.
- Motion is rewarding and brief: a lift on hover, a pop on a new chip, a party when you mark a job applied.

## Colors

A pastel confetti set (eight hues) over one dark aubergine ink, with lavender-tinted neutrals.

### Primary
- **Aubergine Ink** (#2b2230): All text on light surfaces, the primary Apply button, the selected-chip fill, the focus ring. Also the dark-mode canvas.
- **Sunshine** (#ffd23f): The light-mode page ground, the "Fair" verdict, the "New" pill, the hero highlight mark, the dark-mode brand/selected colour.

### Secondary (the verdict and state set)
- **Mint** (#8de3c0): "Strong" verdict, good-tone fit chips, "Submitted".
- **Lilac** (#c9b8ff): "Weak" verdict.
- **Bubblegum** (#ff9ec4): "Applied" state: the Applied pill, the applied button, and the card top once applied.

### Tertiary (card-top tints, decorative only)
- **Peach** (#ffb88f), **Sky** (#9ad7ff), **Aqua** (#a9e7ef), **Lime** (#d6ef9b): The four colours a card top can take, chosen by a stable hash of the company name.

### Neutral
- **White** (#ffffff) card and panel surface; **Well** (#f3f0f8) for tags, secondary buttons and fields; **Line** (#ebe7f1) and **Line Strong** (#d9d2e4) for borders; **Ink Soft** (#5b5063) and **Ink Faint** (#5f5568) for secondary text.
- Dark mode: sheet #171320, well #241e2e, lines #2d2638 / #3d3449, ink #f5f0fa, soft #b9aec4. The sheet is darker than the aubergine canvas (#2b2230), so cards sink into the ground rather than glow on it.
- **Danger** (#b3261e light, #ff9a9a dark) is the only non-pastel signal colour.

### Named Rules
**The Verdict Is Not Decoration Rule.** Card tops never use verdict colours (mint, sunshine, lilac, bubblegum) while the card is judged: they draw only from peach, sky, aqua and lime, so the pill alone names the verdict. The single exception is the applied state, where the top turns bubblegum because "Applied" is the thing being celebrated.

**The Fixed Ink Rule.** Text on any pastel face uses the fixed ink (#2b2230, `ink-fixed`) in both themes, never the theme ink. Faces stay pastel in dark mode, so the ink on them must not flip to light.

**The Spelled-Out Verdict Rule.** A verdict is always a word in a pill (Strong, Fair, Weak, Pass, Applied), never colour alone. "Pass" and "Not reviewed" use the grey well, not a pastel.

## Typography

**Display Font:** Bricolage Grotesque (with ui-rounded, system-ui, sans-serif), self-hosted variable, weights 200 to 800.
**Body Font:** Figtree (with system-ui, Segoe UI, Roboto, sans-serif), self-hosted variable, weights 300 to 900.

Bricolage is tight and chunky with negative tracking; Figtree is round and friendly, set bold at small sizes so pills stay legible. A mono face is declared (`--font-mono`: Geist Mono) but no shipped component uses it.

### Hierarchy
- **Display Hero** (800, clamp(38px, 6vw, 76px), line-height 0.95, -0.035em, max 15ch, balanced): The hero headline, with one word highlighted in a sunshine mark.
- **Display Score** (800, 34px, line-height 1, -0.04em): The 0 to 100 fit score on a card.
- **Headline** (700, 21px, line-height 1.1, -0.02em): Job title on a card; breaks long words.
- **Wordmark** (800, 24px, -0.04em): "jobhopper" in the header.
- **Body Lead** (400, 18px, ink-soft, max 46ch): The hero line, hidden below the sm breakpoint.
- **Body** (400, 14px, 1.5 to 1.6): Location, descriptions, filter text.
- **Label** (700 to 800, 12px; 13px for company name): Pills, tags, chip counts (tabular figures), verdict.
- **Action** (800, 14px): Button text on a card.

## Layout

A single centred column: header with a 2px bottom line, centred hero, filter chips, then the card grid at 1 column on a phone, 2 from md, 3 from xl, with a 20px gap. Cards are at least 320px tall with 20px side padding. Filter chips scroll horizontally as one row on a phone (with a fade mask and padding so focus rings are not clipped) and wrap from sm. The search and location fields sit side by side from sm. The two hero peek stickers appear only from 960px up. The board is paged ("Show N more"), never the whole list at once.

## Elevation & Depth

Mostly flat with tonal layering: a white sheet over the coloured ground, wells (#f3f0f8) inside the sheet, and 2px lavender borders carrying structure. Shadow is soft and ambient, low-alpha aubergine, with a blur and no offset-only edges.

**Shadow Vocabulary**
- Card: `0 12px 30px rgba(43, 34, 48, 0.1)`.
- Logo tile: `0 6px 14px rgba(43, 34, 48, 0.16)`.
- Hover lift: the card translates up 6px (`translate: 0 -6px`, 0.3s); no shadow change.

### Named Rules
**The No Hard Shadow Rule.** No hard-offset, zero-blur "sticker" shadows. Depth is a blurred ambient shadow or a border.

## Shapes

Round and friendly, in a clear ladder: pills (fully rounded) for every chip, tag, button, input and verdict; 26px for the card; 22px for the "More filters" panel; 18px for the logo tile; 16px for form fields inside a panel; 12px for in-card wells. Borders are 2px (`line`), dashed for the optional Auto-fill action. The card top is clipped by the card's overflow so its colour follows the corner. The logo tile is always white, whatever the face colour.

## Components

### Chips
Rounded-full, 44px high, 16px side padding, 2px border, bold 14px text; a count in tabular figures at 70% opacity. Off: well fill, line border, ink text, darker border on hover. On (`aria-pressed`): ink fill (aubergine; sunshine in dark), inverted text. They live in a "Match" row and a "Quick filters" row; "More filters" and "Activity" are chips with a 16px icon. A chip toggled on by the user pops in (see motion).

### Cards
A white 26px sheet, 2px line border, ambient shadow, 320px minimum height, and a 112px coloured top. The top holds the company logo tile centred (60px, white, 18px radius), an optional sticker bottom-left, and the hide-company button (44px round, translucent white, top-right, rotates 90 degrees on hover). The body holds company (13px bold soft), title (headline), the score beside the verdict pill and status pills, location, metadata tags, "Quick read" fit chips (mint for good, sunshine for warn, grey for neutral), up to four keyword tags, then the actions: Details (well) and Apply (ink) side by side, Mark applied (well, turns bubblegum when applied) with thumbs up/down beside it, and a dashed Auto-fill button. Details expands in place. Cards never nest cards: expanded content uses flat wells, not a second bordered sheet.

### Pills and Verdicts
Status pills are 12px bold, rounded-full, 10 to 12px side padding. Verdict fills: Strong mint, Fair sunshine, Weak lilac, Pass grey well, Applied bubblegum; all pastel fills use fixed ink. "Not reviewed" / "Short description" is a grey well pill with a dot.

### Search fields
Rounded-full, 48px high, 2px line border, well fill, 20px padding, 16px leading icon, transparent inner control.

### Hero and Hopper
A centred headline with a sunshine highlighted word, a lead sentence, and two count pills (grey well; mint for strong matches). Under it Hopper, the hermit-crab mascot, walks a dashed 3px line between two ends and plays a pose gag at each (cheer hop, heart eyes, pearl, wink). It pauses off-screen and stands still, as a sticker, under reduced motion. Two small peek stickers (70 to 90px, tilted 8 to 18 degrees) sit beside the headline on desktop only.

### Loading board
Six placeholder cards with the real card tops (peach, sky, aqua, lime), white translucent bars, breathing in turn 120ms apart.

## Stickers

Stickers are the owner's Hopper poses, numbered 1 to 32, shown as die-cut images inside the card top.
- About 1 card in 5 (`STICKER_CHANCE` 0.2), chosen by a stable hash of the job, so a card keeps its sticker when sorted, filtered or paged.
- Placed left side of the coloured top, bottom edge, 72px wide, tilted by -5 to +5 degrees per job; never over the logo, hide button or text.
- At least 3 cards between two stickers (`MIN_GAP` 3); closer ones are dropped.
- Mood pools by verdict: strong (1, 6, 10, 15, 16, 17, 18, 19, 20, 24), fair (4, 7, 8, 13, 26, 27, 29, 31), weak (5, 11, 25, 30, 29, 23), applied (18, 20, 24, 6, 10). Unknown verdicts use the weak pool.
- Angry (12, 32) and crying (2, 21) poses are never used, on cards or in the hero peeks.
- Hero peeks are random per visit from a fixed happy pool, desktop only.
- Stickers are decorative: empty alt, `aria-hidden`.

## Motion

Reward and feedback, never between the eye and the next role. All under `prefers-reduced-motion: no-preference`.
- Card hover: lift 6px, 0.3s `cubic-bezier(0.22, 1, 0.36, 1)`; the logo hops (0.5s, overshoot ease, up 6px, scale 1.12, rotate -6 degrees).
- New chip (Applied, selected thumb): `chip-pop` 0.45s, scale 0.4 to 1.
- Strong match: one shine sweep, 1.1s after a 0.4s delay.
- **The "I applied" moment** (timings in `utils/appliedMoment.ts` and the end of `index.css`), played only when a card goes from not applied to applied just now (a mark under 5s old, `freshMs` 5000), never on load, paging, or a late snapshot sync:
  - Wash: a bubblegum circle spreads over the card top from the button, 600ms, `cubic-bezier(0.22, 1, 0.36, 1)`; the old tint stays until it is covered.
  - Card party: 700ms, `cubic-bezier(0.34, 1.4, 0.64, 1)`, translate up 12px / 6px / 2px with rotation -2, 2, -0.6 degrees. Uses individual `translate` and `rotate` properties so the list reorder animation, which owns `transform`, is not overridden.
  - Button squish 380ms (scale 0.9, 0.82) and check draw 450ms after a 120ms delay.
  - Sticker hop 900ms (up 18px then 9px) on the card's sticker; a card without one shows a spare celebrating pose from the applied pool for the moment, then hides it.
  - Confetti: three waves 400ms apart (`waves` 3, `waveGapMs` 400), 34, 26, 18 particles, pastel colours, soft gravity 0.45, circles and squares, plus a few hearts in the first two waves. Everything ends at `totalMs` 2800.
- Loading: card breathes (scale 0.985) and bars glow over 1.4s, staggered; stops under reduced motion.
- Inbox wiggle: 2.4s loop, an attention cue.
- **Reduced motion:** all CSS animation and transition durations collapse to 0.01ms; the applied moment does not run at all (only the plain colour change to bubblegum); confetti is disabled; Hopper stands still.

## Do's and Don'ts

### Do:
- **Do** colour card tops only from peach, sky, aqua and lime, picked by a stable hash of the company name (bubblegum only once applied).
- **Do** use fixed ink #2b2230 on every pastel face in both themes.
- **Do** spell the verdict out in a pill: Strong on mint, Fair on sunshine, Weak on lilac, Applied on bubblegum.
- **Do** keep every interactive target at least 44px (`min-h-11`, 44px round icon buttons); search fields 48px.
- **Do** use rounded-full for controls and tags, 26px for cards, 2px borders.
- **Do** use Bricolage Grotesque for display and numbers, Figtree for all other text.
- **Do** use line icons (Lucide, 12 to 16px) with `aria-hidden`, and `aria-label` on icon-only buttons.
- **Do** keep a visible focus ring: 3px ink outline, 2px offset.
- **Do** keep stickers to about 1 in 5 cards, left of the card top, at least 3 apart, with happy poses only.

### Don't:
- **Don't** use verdict colours (mint, sunshine, lilac, bubblegum) as a card top while the card is judged.
- **Don't** use hard-offset, zero-blur shadows.
- **Don't** use emoji as icons or as UI content.
- **Don't** nest a bordered card inside a card.
- **Don't** use angry or crying sticker poses, or place a sticker over the logo, hide button or text.
- **Don't** let the theme ink flip on a pastel face in dark mode.
- **Don't** put motion between the eye and the next role: no looping animation on cards, and no confetti on load or paging.
- **Don't** use neon, corporate grey, or dark-by-default styling.
- **Don't** edit `web/src/v1`; it is the frozen classic view and not part of this system.
