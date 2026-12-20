# WCAG 2.2 AA for the Midcurve panel

Each row is a WCAG 2.2 success criterion that applies to the panel, where it lives in Midcurve's code, and what passing looks like. Criteria about video, audio, page titles, multi-page navigation or authentication don't apply to a single docked panel and are left out.

## Criteria

| Criterion | Where in Midcurve | Passing looks like |
| --- | --- | --- |
| 1.1.1 Non-text content | Icon buttons built in `app.js` and `widgets.js`; `#graph` canvas | Every icon button has an `aria-label`. The canvas has a label and a live text summary of what is selected. |
| 1.3.1 Info and relationships | `#drawer` tabs, `.dsec` sections, `#chan-list` tree | Tabs, headings and the channel tree use real roles (`tablist`, headings, `tree`/`treeitem` or a list) rather than styled divs alone. |
| 1.4.1 Use of colour | Channel colours (`AXIS`, `RGBA`, `PALETTE` in `app.js`), `keySel`, slider `.over`/`.alt` | A second cue for each: name, pattern, shape or text. |
| 1.4.3 Contrast (minimum) | `:root` and `.theme-light` in `midcurve.css`; `DARK`/`LIGHT` in `render.js` | Text 4.5:1 on its real surface, in dark and light host skins. |
| 1.4.4 Resize text | Root `font-size: 11px`; fixed `px` sizes across `midcurve.css` | The panel stays usable at 200% text (a scale setting is acceptable for a CEP panel). |
| 1.4.10 Reflow | `@media (max-width: 720px)` and `460px` rules | Narrow panels overlay side panels; nothing needs two-way scrolling except the graph itself. |
| 1.4.11 Non-text contrast | Control borders, focus rings, keys, handles, curves | 3:1 against the adjacent colour. |
| 1.4.12 Text spacing | Fixed heights (`height: 22px`/`24px`) on rows, buttons and inputs | Labels don't clip when line height and letter spacing increase. |
| 1.4.13 Content on hover or focus | Popovers, `title` tooltips, slider option popovers | Dismissible with Escape, hoverable, and they stay until dismissed. |
| 2.1.1 Keyboard | `#sliderbar` sliders, canvas, splitters, channel list | Every pointer action has a keyboard path, using keys registered in `bridge.js`. |
| 2.1.2 No keyboard trap | Modal graph ops (`g.op.type === 'modal'`), menus | Escape always leaves; focus returns to where it came from. |
| 2.2.2 Pause, stop, hide | Toasts | Toasts don't auto-dismiss errors the user still needs to read, or they're also in a log. |
| 2.3.3 Animation from interactions (AAA, recommended) | `.toast`, `.tool-more` transitions, canvas view changes | Reduced under `prefers-reduced-motion`. |
| 2.4.3 Focus order | DOM order in `index.html` | Top bar, toolbar, channels, graph, drawer, inspector. |
| 2.4.7 Focus visible | `outline: none` on inputs and `#graph` | A visible `:focus-visible` ring on every focusable element. |
| 2.4.11 Focus not obscured (minimum) | Menus, overlay side panels under 720px | Focused control is never fully hidden behind an overlay. |
| 2.5.7 Dragging movements | Sliders, keys, handles, lattice, splitters | A single-pointer or keyboard alternative to each drag (steppers, arrow keys or typed values in the inspector). |
| 2.5.8 Target size (minimum) | `.mini` (20×18), `.tslider-opt` (16 wide), `.icon-btn` (26×24) | 24×24 CSS px, or enough spacing. |
| 3.2.1 / 3.2.2 On focus, on input | Option inputs in the Tools tab, inspector fields | Focusing or typing doesn't run an edit until committed (Enter or blur). |
| 3.3.1 / 3.3.3 Error identification and suggestion | Inspector numeric fields, host errors shown as toasts | Errors say what was wrong and how to fix it, in text. |
| 4.1.2 Name, role, value | All custom controls | Sliders expose `role="slider"` and value; toggles expose `aria-pressed`; tabs expose `aria-selected`. |
| 4.1.3 Status messages | `#toasts`, sync dot (`#sync-dot`), slider HUD | Announced through `role="status"` or `aria-live`, without moving focus. |

## Status after the WCAG pass (2026-12-17)

The first pass fixed the baseline that this skill was written against. Re-measure before relying on it.

**Fixed**
- Contrast: `--muted`, `--text` and `--field-line` are recomputed from the host skin in `Bridge.applySkin()` with `U.greyFor()`, so they hold 7:1 / 4.5:1 / 3:1 at any After Effects brightness. Accent text uses `--accent-text`; filled selected states use `--accent-fill` (#2b72e0: white text 4.58:1, 3.09:1 against `--bg-2`). Canvas labels are 52% white (5.5:1) and 62% black (5.8:1).
- Keyboard: tool sliders are `role="slider"` (arrows 1%, Shift 10%, Enter applies, Esc cancels). Menus take arrows, Enter, Right/Left and Esc, and hand focus back. Channel names are buttons. Tab only switches value/speed while the graph or nothing has focus.
- Focus: a 2px accent ring on buttons, sliders and the graph; text fields get a 2px accent border.
- Names and state: toggles set `aria-pressed` through `UI.setOn()`; eye buttons name their channel; the dimension twist is labelled with `aria-expanded`; toasts are a polite live region.
- Size: channel rows, `.mini` buttons and option rows are 24px.
- Motion: `prefers-reduced-motion` turns off transitions and animations.
- Colour modes and size: Display menu sets theme, a colour-blind safe palette and interface scale. CSS sizes are `calc(Npx * var(--s))`; canvas text and the ruler read `UI.scale`. No scale below 100%, so targets stay 24px.
- axe-core (WCAG 2.0–2.2 A/AA tags) reports no violations on the Keys, Tools and Buffer tabs at host skins #1d, #23, #47, #b8 and #d6.

**Still open**
- Light graph: channel colours are now darkened to 3:1 at runtime (`U.ensureContrast` in `App.chanColor`). Darkening pulls the colour-blind yellow toward olive, so check the light + colour-blind combination by eye when the palette changes.
- The graph canvas itself has no keyboard way to pick a key. The inspector fields and command buttons cover editing once keys are selected.
- Pointer-only gestures with no single-pointer alternative: check middle-drag pan and the lattice before claiming 2.5.7.
