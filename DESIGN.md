# NodeWeare Design

Mode: **Operate** — people are mid-task (chatting with agents, approving risky actions). The tool should disappear into the task; brand lives in precise details.

## World: porcelain, obsidian & redline

Since v2.3 the desktop follows the iOS app's palette (T3 Code-inspired porcelain light / true-OLED dark, chosen by *System · Light · Dark*). One blue accent marks "what you can act on". Red is reserved for the **redline** — the human approval gate — and appears nowhere else, so a red line always means "a person must decide".

## Tokens (desktop `ui/src/styles/tokens.css`, mirrored by iOS `AppPalette`)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#FCFCFC` | `#0A0A0A` | canvas |
| `--paper-2` | `#F4F4F5` | `#111111` | sidebar / grouped panels |
| `--paper-3` | `#EBEBEE` | `#1C1C1E` | pressed / selected fill |
| `--surface` | `#FFFFFF` | `#141414` | cards, inputs, composer |
| `--line` | `#E4E4E7` | `#232325` | hairlines (border **or** shadow, never both) |
| `--ink` | `#27272A` | `#F5F5F5` | primary text |
| `--ink-2` | `#6F6F79` | `#9A9AA1` | secondary text |
| `--ink-3` | `#8A8A94` | `#74747B` | tertiary / meta |
| `--accent` | `#1B4ED8` | `#346BF1` | primary action, selection, focus |
| `--redline` | `#C10007` | `#FF6467` | approvals only |
| `--ok` | `#248C54` | `#38D17A` | ready / approved / diff additions |
| `--warn` | `#BB4D00` | `#FFB900` | needs sign-in / modified files |

Radii: 8 (controls) · 12 (panels, cards) · 999 (small chips only).
Shadow (floating layers only): `0 12px 32px -12px rgb(28 27 24 / .22), 0 2px 6px -2px rgb(28 27 24 / .08)`.

## Type

One sans for everything — the platform UI face, so CJK and Latin share native metrics: `system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI"`. Mono only for real data (device IDs, fingerprints, commands, code): `"JetBrains Mono", "Cascadia Code", Consolas`.
Scale (rem): 0.75 · 0.8125 · 0.875 (body) · 1 · 1.25 · 1.625. Weights 400 / 500 / 600. Tracking −0.01em on headings. Tabular numerals for counts and IDs.

## Motion

Thesis — **the redline is drawn**. When an approval arrives, its card enters and a vermilion line draws across it (clip-path, 520 ms, `cubic-bezier(.16,1,.3,1)`). Approve: the line turns green and the card folds away. Reject: the line holds, the card folds. That is the one authored moment.

Everything else is feedback, 120–260 ms, exponential ease-out, exits faster than entrances:
- selection indicator slides between rows (transform);
- new messages settle in (opacity + 4px + 2px blur release);
- streaming text shows an ink caret; the send button morphs into Stop while agents work;
- panels slide from their edge; dialogs rise 6px from 98% scale over a fading paper scrim.

Ported from iOS (`ui/src/styles/motion.css`, `Logo.tsx`, `Splash.tsx`; same curves as `AppMetrics` / `SplashOverlayView`):
- **Launch splash** — the triangle mark turns one edge (120°, `cubic-bezier(.78,0,.14,1)`, 1060 ms) with faint motion-blur ghosts, then a rack-focus handoff (660 ms): the mark blurs out and grows while the app sharpens from 28 px blur and 96% scale. Once per window session; click skips.
- **Brand mark** — clicking it replays the one-edge spin.
- **Page switch** — home ↔ conversation pages focus in from a 14 px blur with a small slide in the direction of travel (page spring, response .36 / damping .86).
- **Spring press** — controls dip to 95% (icon buttons 88%) in 90 ms and spring back with the iOS bounce spring (response .26 / damping .62) as a CSS `linear()` curve.

The iOS Liquid Glass tab bar is phone-only and not ported.

`prefers-reduced-motion`: no spatial movement, no splash, no blur; keep opacity/color state changes.

## Components

Every control ships default / hover / focus-visible / active / disabled / loading. Icons are Lucide, 1.75 stroke, 16–18 px. Empty states teach the next action. No eyebrow labels, no gradient text, no glass, no card grids as page structure.
