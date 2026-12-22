# PARASITE Pixel-Art Standard

This specification defines the single visual contract for environments, characters, doors, equipment, and UI icons across `PARASITE`. It builds on the existing integer-grid foundations in `client/roles/pixels.ts`, `public/js/icons.js`, `public/js/habitat.js`, and `client/render/deck.ts`.

## 1. Canonical Pixel Grids

| Asset class | Grid / texel density | Coordinate rule | Primary source |
| --- | --- | --- | --- |
| UI & HUD icons | `16 × 16` | Integer paths only, `fill="currentColor"`, no strokes | `public/js/icons.js`, `views/game/*.html`, `views/screens/*.html` |
| Room terminals & pickups | `22 × 17` (`80 × 64` fallback body) | Integer rects/paths with `1px` dark outline | `public/js/room-interior.js` (`objectArt`) |
| Living flight suit | `client/incident/suit.ts` integer master grid (`40 × 50`) | Integer boxes/paths, four directions, stable crew stripe, uniform scale across lobby, deck, ballot, locker | `client/incident/suit.ts`, `public/js/suits.js`, `public/js/client.js` |
| Downed casualty suit | `72 × 48` | Integer boxes/paths sharing victim public suit recipe | `client/incident/suit.ts` |
| Pressure doors (`.pressure-gate`) | `132 × 64` (top/bottom) / `64 × 132` (left/right) | Integer geometry aligned with wall mount anchors | `public/js/habitat.js` (`gate`) |
| Static room floor (`.habitat`) | `2` world units per texel (`W/2 + 192 × H/2 + 192`) | Nearest-neighbor upload, `antialias: false`, `resolution: 1` | `public/js/habitat.js`, `client/render/deck.ts` |

## 2. Outlines & Stroke Rules

- Outline ink: `#070e20` (`pixels.ts`), `#080f20` (`habitat.js`), or `#060d1b` (`objectArt`).
- Use filled integer paths instead of thin fractional strokes.
- Never use `stroke-width` values such as `1.35`, `1.6`, or `1.8`, and never use `stroke-linejoin="round"` or `stroke-linecap="round"` on pixel icons, sprites, or doors.
- Minimum outline thickness: `1` unit on `16 × 16` / `22 × 17` grids; `2` world units (`1` texel) on room floors and doors.

## 3. Shared Palette & Themes

- Core structural tones come from `client/roles/pixels.ts`:
  - Ink / shadows: `ink #070e20`, `deep #17223d`
  - Metals: `steel #354966`, `mid #647b94`, `pale #aecbd6`, `ice #efffff`
  - Industrial accents: `rust #a4432b`, `orange #f6833c`, `gold #ffd094`
- Sector accent colors (`--sector`) and dark UI themes (`abyss`, etc.) come from CSS custom properties and `public/js/habitat.js` `palettes`.
- UI icons inherit `fill="currentColor"` so contrast remains tied to theme tokens and WCAG AA checks.

## 4. Shadows & Lighting

- Use hard stepped bottom/contact shadows and a crisp top highlight rim (`#ffffff29` / `#dcf9ff` / `#ice`).
- Avoid fuzzy CSS blur filters or large multi-stop soft glows on doors, suits, or icons.
- Dynamic room lighting uses the stepped PixiJS overlay pattern in `client/render/deck.ts` (`antialias: false`, stepped concentric ellipses, no per-frame filters).

## 5. Display Scaling & Crispness

- Every pixel SVG MUST declare:
  - `shape-rendering="crispEdges"`
  - `preserveAspectRatio="xMidYMid meet"`
- Every pixel raster `<canvas>` (`.habitat`, `.gpu-floor`, `.practice-floor`) MUST use:
  - `image-rendering: pixelated;` with `image-rendering: crisp-edges;` fallback
  - PixiJS `scaleMode = 'nearest'`
- Camera and layout scaling MUST be uniform (`scaleX === scaleY`), never `preserveAspectRatio="none"` on icons, doors, suits, or equipment.
- At rest, camera translation snaps to device pixels (`public/js/pilot.js`) to keep stationary edges crisp.

## 6. Tracked Legacy Migration Inventory

The following legacy smooth or stretched assets are intentionally deferred so this standard does not disturb unrelated roadmap phases:

| Asset / selector | Current trait | Target phase |
| --- | --- | --- |
| `public/js/deck-art.js` | Smooth Bézier curves (`Q`, `T`), circles/ellipses, `rx="33"`, `1200×600` coordinates | Phases 07–09 (Architecture & Room Design) |
| `public/js/habitat.js` `glow()` / diagonal `line()` | `createRadialGradient` glows and angled hazard strokes | Phases 09 & 11 (Details & Lighting) |
| `.organic-panel-shape` (`create-room.html`, `results.html`, `voting.html`) | `preserveAspectRatio="none"` curved panel background | Phase 15 (Shared UI Components) |
| `.rc-bulkhead` & `.map-corridors` (`public/js/client.js`) | `preserveAspectRatio="none"` schematic frame & corridor layer | Phases 07 & 15 |
| `create-room.html` `.map-preview`, `views/shared/loading-station.html`, `public/art/` | Decorative smooth map/bay illustrations and raster space backdrops | Phases 07, 16 & 17 |
