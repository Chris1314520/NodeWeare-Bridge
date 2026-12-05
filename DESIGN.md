# NodeWeare Design

Mode: **Operate** — people are mid-task (chatting with agents, approving risky actions). The tool should disappear into the task; brand lives in precise details.

## World: paper & redline

A warm paper ledger with dark ink. One ink-blue accent marks "what you can act on". Vermilion is reserved for the **redline** — the human approval gate — and appears nowhere else, so a red line always means "a person must decide".

## Tokens (shared by desktop `ui/` and mobile `mobile/`)

| Token | Value | Use |
|---|---|---|
| `--paper` | `#FAF8F4` | content surface |
| `--paper-2` | `#F3F0E9` | sidebar / secondary panels |
| `--paper-3` | `#ECE7DE` | pressed / selected fill |
| `--line` | `#E4DED3` | hairlines (one elevation cue per element: border **or** shadow) |
| `--ink` | `#1C1B18` | primary text |
| `--ink-2` | `#5F5B53` | secondary text (≥4.5:1 on paper) |
| `--ink-3` | `#8A857B` | tertiary / meta (large or non-essential only) |
| `--accent` | `#2B4FD8` | primary action, selection, focus |
| `--accent-soft` | `#E8EDFC` | selected rows, mention chips |
| `--redline` | `#C43D22` | approvals only |
| `--redline-soft` | `#FBEAE4` | approval surface |
| `--ok` | `#2E7A4E` | ready / approved |
| `--warn` | `#A86A12` | needs sign-in |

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

`prefers-reduced-motion`: no spatial movement; keep opacity/color state changes.

## Components

Every control ships default / hover / focus-visible / active / disabled / loading. Icons are Lucide, 1.75 stroke, 16–18 px. Empty states teach the next action. No eyebrow labels, no gradient text, no glass, no card grids as page structure.
