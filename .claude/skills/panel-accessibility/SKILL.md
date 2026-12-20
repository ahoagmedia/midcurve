---
name: panel-accessibility
description: Accessibility rules for the Midcurve CEP panel, based on WCAG 2.2 AA and adapted to an After Effects panel. Use it whenever you add or change panel UI (a control, slider, menu, popover, toast or the inspector), change colours, themes, the channel palette, font sizes or scaling, change keyboard or pointer handling, or work on the Accessibility and colour-mode items in TASKLIST.md. Also use it to audit or review the panel for accessibility.
---

# Panel accessibility (WCAG 2.2 AA for a CEP panel)

Midcurve is a web page (HTML, CSS, canvas) running in After Effects' embedded Chromium. That means WCAG applies almost unchanged. Two things are different from a website:

- **The host owns some keys.** The panel only receives the keys it registers in `registerKeys()` in `extension/js/bridge.js`. Every other key goes to After Effects. A keyboard path that needs an unregistered key doesn't work in AE, even though it works in the browser demo.
- **The host sets the theme.** `applyTheme()` in `bridge.js` reads AE's panel background colour and derives `--bg`, `--bg-1`, `--bg-2` and `--bg-3` from it, switching to `.theme-light` above 0.55 luminance. Contrast has to hold across AE's brightness range, not just for the default `#232323`.

The target is **WCAG 2.2 level AA**. `references/wcag-for-panels.md` maps each criterion that matters here to Midcurve's code, and lists the gaps known when this skill was written.

## Workflow

1. **Before changing UI**, read the relevant section of `references/wcag-for-panels.md`.
2. **Check every colour pair you add or change** with the contrast script. It composites `rgba()` over the background the way the browser does:
   ```bash
   node .claude/skills/panel-accessibility/scripts/contrast.mjs '#8d8d8d' '#2b2b2b'
   ```
   Check against `--bg`, `--bg-1`, `--bg-2` and `--bg-3`, in both the dark default and a light host skin (canvas `LIGHT` in `extension/js/ui/render.js`).
3. **Check the keyboard path** for anything a mouse can do: reach it with Tab, see where focus is, operate it, and leave it with Escape. Check it in the browser demo (`npm run demo`) and note any key that would also need registering for AE.
4. **Run `npm test` and `npm run e2e`.** Add an e2e step when a change adds a keyboard path, so it doesn't regress.
5. **Say what you couldn't verify.** Screen-reader output, AE's own focus handling and Windows High Contrast need a person in After Effects. List those for the owner rather than claiming them.

## Rules for Midcurve

**Contrast (1.4.3, 1.4.11)**
- Text, including `--muted` labels, values in `.tslider-val` and canvas axis labels: at least 4.5:1 against the surface it actually sits on.
- Control boundaries, focus indicators, keys, handles and curves: at least 3:1 against the graph background.
- Don't rely on `--line` or `--line-2` (7% and 12% white) as a control's only boundary. They measure about 1.2:1 and 1.5:1. Text fields use `--field-line`.
- Use the tokens, not raw colours: `--muted`, `--text` and `--field-line` are recomputed per host skin in `Bridge.applySkin()`; accent text is `--accent-text`; a filled selected state with white text is `--accent-fill`. `U.contrast()` and `U.greyFor()` in `core/util.js` do the maths at runtime.
- Toggle buttons go through `UI.setOn(button, on)` so `aria-pressed` tracks the `.on` class.

**Colour is never the only cue (1.4.1)**
- Channel colours (red, green and blue for X, Y and Z, plus `PALETTE` in `app.js`) must be backed by a text label, a pattern or a shape: the channel name in the list and inspector, dash or marker differences on the canvas, or a label at the curve end.
- Selected keys use `keySel` orange. Selection also needs a shape or size change.
- Slider states (`.over` orange for overshoot, `.alt` purple) also show text in `.tslider-val` or the HUD.

**Keyboard (2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11)**
- Every control is a real `<button>`, `<input>` or `<select>`, or has `role`, `tabindex="0"` and key handlers.
- Never set `outline: none` without a visible replacement. Use `:focus-visible` with a 2px ring in `--accent` that meets 3:1.
- Sliders in `#sliderbar` need a keyboard equivalent of the drag: arrow keys to nudge, Shift and Alt for the modifier behaviours, Enter to commit, Escape to cancel. Expose them as `role="slider"` with `aria-valuenow` and `aria-valuetext`.
- The canvas (`#graph`, already `tabindex="0"`) needs keyboard selection and nudging of keys, and an `aria-live="polite"` region that announces the selection and value changes ("Position X, frame 30, value 110").
- Menus and popovers trap Tab while open, close on Escape, and return focus to the control that opened them.

**Names, roles and state (4.1.2, 1.3.1)**
- Icon buttons (`.icon-btn`, `.mini`, `.tslider-opt`) need an `aria-label`. A `title` alone isn't enough.
- Toggles use `aria-pressed`. Tabs in `#drawer` use `role="tablist"`, `role="tab"` and `aria-selected`, with arrow-key movement.
- Toasts go to a `role="status"` region (errors to `role="alert"`).

**Size and scaling (1.4.4, 1.4.10, 1.4.12, 2.5.8)**
- The root font size is 11px. Size UI in `rem` or `em` where you can, so one setting scales the panel (the colour-mode and scaling item in TASKLIST.md).
- Pointer targets should be at least 24×24 CSS px (2.5.8). `.mini` is 20×18 and the slider option button is 16px wide. Grow them, or space them so a 24px circle around each target doesn't overlap a neighbour.

**Motion (2.3.3, 2.2.2)**
- Respect `prefers-reduced-motion`: shorten or remove transitions (`.toast`, `.tool-more`) and don't animate canvas view changes.

## Out of scope

- Adobe's own `adobe/skills` marketplace has no CEP, ExtendScript or After Effects skill, and its `accessibility-fix` skill is only for AEM Edge Delivery sites. Don't use it here.
- AE's own UI (the Timeline, comp viewer and menus) is Adobe's. Only the panel is ours to fix.

## Sources

- WCAG 2.2: https://www.w3.org/TR/WCAG22/ (overview: https://www.w3.org/WAI/standards-guidelines/wcag/)
- Understanding documents for each criterion: https://www.w3.org/WAI/WCAG22/Understanding/
- The A11Y Project checklist: https://www.a11yproject.com/checklist/
- ARIA Authoring Practices (slider, tabs, menu patterns): https://www.w3.org/WAI/ARIA/apg/patterns/
