# Decisions and history

Why Midcurve works the way it does, and how it got here. `README.md` says what the panel does; this file says why. Read the relevant part before changing a behaviour listed here, and add an entry when a decision is made or reversed.

## Product

| Decision | Why |
| --- | --- |
| Tweening comes first | "Better tweening functionality" was the main reason for the project in the original brief. Everything else supports it. |
| Blender and Houdini set the quality bar | The brief asked for a graph editor "built to standards like Blender and Houdini", with tools modelled on Houdini's Animation Toolbar and Blastframe's GraphKit. When a behaviour is unclear, check how those tools do it. |
| It's a dockable panel | It has to sit in the After Effects workspace beside the Timeline, with a modern UI. |
| Every edit is one After Effects undo step | Undo has to behave the way it does for native edits. Steps are named `Midcurve: …`. |
| Free, with no paid tier or locked features | It's a passion project. Donations are optional and never unlock anything. |
| Buy Me a Coffee is the only way to donate | `.github/FUNDING.yml` gives the repo its Sponsor button, and the README's Support section has the link and a QR code. |

## Interaction

These came from the owner's notes after using builds in After Effects, and from `TASKLIST.md`. Check with the owner before changing them.

| Behaviour | The note behind it |
| --- | --- |
| **Link X/Y/Z** (on by default): a tangent edit on one dimension applies to the others, with speeds scaled to each dimension's own move | Adjusting X, Y and Z together keeps scaling uniform. |
| **Tangents in unison** (on by default): dragging one handle reshapes the same-side handle of every selected key, on any property. Shift+click edits one handle alone | Easing can be orchestrated across properties. |
| **Pose sliders insert a key at the playhead** when there isn't one, unless the playhead sits on a selected key | Any slider should work straight away, with no keying first. |
| **Alt while dragging Tween** aims the tangents at the neighbouring keys. Releasing Alt reverts, even if the mouse hasn't moved | A clean in-between with no overshoot or anticipation. |
| **Middle-drag step ladder** on sliders (10%, 1%, 0.1%) | Matches Houdini's variable scrubbing. |
| **B/L/H buttons show After Effects' keyframe glyphs** | Visual reinforcement for the letters. |

## Technical

| Decision | Why |
| --- | --- |
| CEP panel, no build step, plain scripts on the global `AT` | The panel can be edited and reloaded directly. A new script needs a `<script>` tag in `extension/index.html`, in dependency order. |
| The panel calls `window.__adobe_cep__` directly and doesn't bundle Adobe's `CSInterface.js` | No Adobe code is in the repo. If `CSInterface.js` is ever added, keep it under Adobe's own license and say so in the README. |
| A strict fake of After Effects (`extension/dev/ae-mock.js`) runs the real `host.jsx` | Every feature can be tested without opening After Effects, and the same mock powers the browser demo. |
| The host restores the Timeline selection after writing keys, and the panel reloads only on a real selection change | Rebuilding keys (any retime) can change After Effects' own selection, which used to drop properties from the panel. The mock reproduces this as `AEMock.quirks.rebuildSelects`. |
| Text, field and accent colours are derived from the host skin at runtime | They hold WCAG 2.2 AA contrast at any After Effects brightness. |
| Interface size uses `calc(Npx * var(--s))`, not CSS `zoom` | Pointer maths stays correct in CEP's older Chromium. No size goes below 100%, so targets stay 24px. |
| **Tab** switches the value and speed graphs only while the graph, or nothing, has focus | Keyboard users need Tab to move around the panel. |
| CI runs only the unit tests (`npm test`, Node 22) | The browser tests need Playwright, which isn't a project dependency. Run `npm run e2e` locally before pushing. |
| Releases are signed from `dist/midcurve`, which `npm run package` rebuilds each time | The v0.9.0 `.zxp` was staged by hand and shipped a second copy of the extension in an `extension/` subfolder, including `.debug`. |
| `adobe/skills` is registered but not installed, and the repo has its own `panel-accessibility` skill | Adobe's marketplace had no After Effects, CEP or ExtendScript skill, and its accessibility skill covers only AEM Edge Delivery sites (checked Dec 2026). |

## Project

| Date | Decision |
| --- | --- |
| 2026-12-17 | Named **Midcurve**, for the "half curve" idea of in-betweening and subdividing curves. The working name was Aetween. |
| 2026-12-17 | Licensed **GPL-3.0-only**. It's open source, and anyone who distributes a copy, paid or free, has to pass on the full source. |
| 2026-12-17 | First release is **v0.9.0, a public beta**, so people expect rough edges. |
| 2026-12-17 | Credit line: "Claude generated with direction from Andrew Hoag (@ahoagmedia)". |
| 2026-12-20 | The CHANGELOG keeps its line about the rename from Aetween, and the README names the working title on purpose. |
| 2026-12-20 | The `v0.9.0` tag points at the squashed `v0.9.0 Beta Release` commit. The signed `.zxp` on the Release was built before the squash, from an identical `extension/` folder. |
| 2026-12-22 | This repository is the single source of truth for Midcurve development. |
| 2026-12-22 | **midcurve@ahoagmedia.com** is the one contact email, in the README and `CONTRIBUTING.md`. |

## Open questions

- **Ctrl+Tab for the value/speed switch.** Suggested during the accessibility pass, as in Blender, so Tab could always move focus. Not decided.
- **Picking keys on the graph canvas from the keyboard.** Not built yet. The inspector and command buttons cover editing once keys are selected.
- **CEP's future.** Whether Adobe's newer UXP panels will replace CEP in After Effects, and when, hasn't been researched.

## Timeline

| Date | What happened |
| --- | --- |
| 2026-10-05 | First session, 1 hour 48 minutes from the first prompt to five commits: curve model, host, mock and 26 tools; then the panel; then the README and install scripts; then two rounds of the owner's notes (linked X/Y/Z, playhead keying and Alt tangents; then tangents in unison). |
| 2026-10-06 | `TASKLIST.md` and `CLAUDE.md` added. |
| 2026-10-29 | First shown, under its working name, at NY Product Design's Designers Demo Night. |
| 2026-12-17 | Renamed and licensed. Step ladder, keyframe glyphs, WCAG 2.2 AA pass and Display menu. |
| 2026-12-19 | v0.9.0 released, tested on After Effects 26.5.4 on Windows 11 Pro. Tests on GitHub Actions and issue templates added. |
| 2026-12-20 | README hero GIF and social preview image. |

The development commits before the release were squashed into the `v0.9.0 Beta Release` commit, so `git log` starts there.
