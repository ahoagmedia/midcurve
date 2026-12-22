# Midcurve

[![Tests](https://github.com/ahoagmedia/midcurve/actions/workflows/test.yml/badge.svg)](https://github.com/ahoagmedia/midcurve/actions/workflows/test.yml) [![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/ahoagmedia)

A dockable graph editor and animation toolbar for Adobe After Effects, built to the standard of Blender's and Houdini's graph editors. It adds multi-channel color-coded curves, 3D-style navigation, a lattice cage, buffer and ghost curves, and the tweening sliders animators know from Houdini's Animation Toolbar and Blastframe's GraphKit.

![Midcurve in action: the Tween slider, tangents in unison across two properties, and the lattice cage](docs/midcurve-hero.gif)

## TL;DR: Install

### Option 1: ZXP Installer (easiest)

1. Download the latest signed `.zxp` file from [Releases](https://github.com/ahoagmedia/midcurve/releases).
2. Install the free [ZXP Installer](https://aescripts.com/learn/zxp-installer/) from aescripts + aeplugins (macOS and Windows).
3. Quit After Effects.
4. Open ZXP Installer and drag the `.zxp` file into its window. If it asks for an app, choose After Effects.
5. Reopen After Effects and go to **Window › Extensions › Midcurve Graph Editor**.

### Option 2: Install script (for development)

Clone or download this repo, run `scripts/install-dev.sh` (macOS) or `scripts/install-dev.ps1` (Windows), then restart After Effects and open **Window › Extensions › Midcurve Graph Editor**.

### Start animating

Select animated layers or properties in the Timeline, and their curves appear in the panel.

Requires After Effects 2022 or later. Trouble installing? Email midcurve@ahoagmedia.com.

## Why Midcurve

After Effects' graph editor makes you set keys and influence values one at a time. Houdini, and Blender with the GraphKit add-on, give animators a toolbar of sliders instead. Midcurve brings that workflow to After Effects.

| Capability | After Effects, out of the box | Houdini · Blender + GraphKit | Midcurve |
| --- | --- | --- | --- |
| Tween / breakdown slider | Not built in | Yes | Yes |
| Blend, amplify, smooth, overshoot | Key by key, by hand or with expressions | One slider each | One slider each |
| Buffer curves to compare edits | Undo is the only way back | Yes (Blender: ghost curves) | Yes |
| Lattice cage to reshape many keys | Basic | Yes | Yes, 2×2 to 5×5 |
| Copy and paste easing across curves | Not built in | Yes | Yes |
| Normalized multi-property view | Not built in | Yes | Yes |

Midcurve was first shown, under its working name AEtween, at NY Product Design's Designers Demo Night on Oct 29, 2026.

## Requirements

- After Effects 2022 (22.0) or later. The panel is a CEP extension (CSXS 11+).
- Unsigned during development, so CEP's `PlayerDebugMode` must be on. The install scripts set it.

## Install

| Platform | Command | Result |
| --- | --- | --- |
| macOS | `scripts/install-dev.sh` (add `--copy` to copy rather than symlink) | `~/Library/Application Support/Adobe/CEP/extensions/com.ahoagmedia.midcurve` |
| Windows | `powershell -ExecutionPolicy Bypass -File scripts\install-dev.ps1` (add `-Link` for a junction) | `%APPDATA%\Adobe\CEP\extensions\com.ahoagmedia.midcurve` |

To distribute a signed build, run `npm run package`. It makes a clean copy of `extension/` in `dist/midcurve`, without `.debug`. Sign that copy, not `extension/` itself, with Adobe's `ZXPSignCmd`:

```
npm run package
ZXPSignCmd -selfSignedCert US CA Company "Name" password cert.p12
ZXPSignCmd -sign dist/midcurve midcurve.zxp cert.p12 password -tsa http://timestamp.digicert.com
```

## Using the panel

Midcurve follows the Timeline selection. Select properties, keyframes, effect groups or whole layers, and the animated properties show up. Turn off the link button in the top bar to pin the current curves.

Every edit goes back to After Effects as one undo step named `Midcurve: …`. Ctrl+Z inside the panel runs After Effects' own Undo.

### Layout

- **Top bar:** Value/Speed graph toggle, view toggles (Normalize, Ghost, Buffer, all handles, frame snap, Lattice), Follow/Pin, reload, undo/redo, help.
- **Animation toolbar:** Houdini-style tool sliders, described under Tools below.
- **Channel list:** layers › properties › dimensions, each with a colour swatch and an eye. Alt+click an eye to solo that channel. Click a row to target that channel; double-click it to select its keys.
- **Graph:** the curves. X/Y/Z are red, green and blue, colour channels use their own colours, and 1D properties get a palette colour each.
- **Side panel:** Keys tab (interpolation, tangents, ease presets, ease clipboard, lattice), Tools tab (command tools with options), and Buffer tab.
- **Inspector:** exact Frame / Value / In and Out speed and influence for the active key. It accepts relative input such as `+=5`, `-=2`, `*=1.5` and `/=2`, and applies to every selected key.

### Navigation and editing

| Action | Input |
| --- | --- |
| Pan | Middle-drag (or Alt+drag) |
| Zoom around cursor | Scroll (Alt: time axis only) · Ctrl+Middle-drag stretches the axes |
| Scroll left / right · up / down | Ctrl+Scroll · Shift+Scroll |
| Frame selected · frame all | F · Home / Shift+F |
| Select · extend · box · subtract | Click · Shift+click · drag · Ctrl+drag |
| All · none · invert | A · Alt+A · Ctrl+I |
| Move keys | Drag (Shift constrains to an axis) or **G**, then X/Y and a typed value |
| Scale keys | **S**, then X/Y and a typed factor (pivot: selection centre or playhead) |
| Tangent handles | Drag. Ctrl changes weight only, Shift changes angle only, Alt breaks the tangent |
| Insert key (shape preserving) | Ctrl+click a curve · **I** at the playhead |
| Delete · nudge | X / Delete · arrow keys (Shift ×10) |
| Interpolation / tangent menus | **T** · **V** |
| Copy / paste ease | Ctrl+C · Ctrl+V (Ctrl+Shift+V pastes to both sides) |
| Value ↔ speed graph · lattice · side panel | Tab · L · N |
| Hide / unhide channels | H · Alt+H (Shift+H hides the others) |

**Speed graph.** Dragging a key sideways retimes it, and dragging it up or down changes its speed. Handles reshape the ease: sideways changes influence, up and down changes speed. Spatial properties and colours have one shared ease in After Effects, so they show a single speed curve here.

**Tangents.** The available modes are Auto (AE auto-Bezier), Unify (continuous), Break and Flat. **Link X/Y/Z** (top bar, on by default) makes a tangent edit on one dimension of Scale or another multi-dimensional property apply to its other visible dimensions too. Speeds scale to each dimension's own move, so scaling stays uniform. **Tangents in unison** (Keys tab, on by default): with several keys selected — on any properties — dragging one handle gives the same-side handle of every selected key the same ease (equal influence, speed scaled to each key's own move), so easing stays orchestrated across properties. Shift+click a handle to edit just that one. Ease In, Ease Out and Easy Ease use an explicit influence %. Weights (influence) can be typed exactly in the inspector.

**Lattice / FFD.** Select two or more keys and press L. A Bezier cage (2×2 up to 5×5) wraps the keys and their handles. Dragging cage points (Shift+click for several) bends everything inside smoothly. The cage stays live across drags until the selection changes.

**Ghost curves.** When a property has an expression, the post-expression result is sampled from After Effects and drawn as a dotted curve behind the keyframed one.

**Buffer curves.** Every edit, whether made in the panel or detected as an edit in AE, stores the curve's previous state. Selected curves show their buffer as a dashed grey line. The Buffer tab lists each curve's history; you can pick any entry, take a Snapshot, or Swap the live curve with the buffer to compare.

**Ease clipboard.** Copy from a single handle, a run of keys, or a whole curve (nothing selected), then paste onto handles, keys or curves. With *Relative speed* on, speeds scale to each target move, so an ease copied from a 0→100 move pastes correctly onto a 50→20 move.

### Tools

Sliders are dragged left or right from wherever you press them. Shift lets the value overshoot past ±100%, Ctrl snaps to 12.5% steps, and right-click (or the arrow) opens the tool's options. Middle-drag opens a Houdini-style step ladder: move up or down to pick 10%, 1% or 0.1% steps, then left or right to scrub in those steps. Pose sliders (Tween, Blend Neighbor, Blend to Frame) work at the playhead: on the selected curves (or all visible curves) they use the key at the playhead, inserting one when there isn't one. If the playhead sits on a selected key, they work on all selected keys instead. Curve tools work on the selected keys, or on the whole visible curves when nothing is selected.

| Tool | What it does |
| --- | --- |
| **Tween** | Breakdown between the neighbouring keys. Centre is the midpoint, the ends are the neighbour values. Hold **Alt** while dragging to aim the key's tangents at the previous/next keys (no overshoot or anticipation); release Alt to go back. |
| **Blend Neighbor** | Blends toward the previous key (left) or the next key (right). |
| **Blend to Frame** | Blends toward the value at Frame A (left) or Frame B (right). |
| **Ease** | Re-shapes the keys onto a perfect ease in (left) or ease out (right). |
| **Amplify** | Scales motion around a pivot: neighbour line, average, first, last or zero. |
| **Smooth / Intensify** | Left smooths jitter, right intensifies it. Alt flips direction while dragging. |
| **Noise / Wave** | Left adds seeded noise, right waves alternating keys in opposite directions. |
| **Arcs** | Pulls keys onto smooth Hermite arcs through the neighbours, coordinated across channels. |
| **Overlap / Time Offset** | Offsets motion in time by re-sampling values, so the curve keeps its length. Supports stagger per channel and cyclic loops. |
| **Reduce / Resample** | Left removes keys greedily and refits handles to keep the shape. Right adds shape-preserving keys, down to one per frame. |
| **Randomize** | Organic value and timing jitter, with seed, that keeps loop ends intact. |
| **Blend to Buffer** | Blends toward (left) or away from (right) the buffer curve. |
| **Align** | Puts keys on a straight line, or on the first, last, average or playhead value. |
| **Distribute** | Spaces keys evenly in time, snapped to frames. |
| **Divide** | Subdivides segments with shape-preserving keys or adds a key every N frames. Can make them holds ("on twos"). |
| **Fade** | Fades the motion in and out over N frames with an easing function. |
| **Flatten Holds** | Flattens tangents of held poses (equal neighbouring keys), and optionally of peaks. |
| **Hold** | Copies each selected key N frames later with flat tangents. Options for ripple and drift (moving hold). |
| **Mirror** | Mirrors keys horizontally around the playhead, or vertically, optionally as a copy. |
| **Offset** | Offsets keys or curves by how much an anchor key changed against the buffer, or by an explicit amount. |
| **Overshoots** | Inserts an anticipation key and an overshoot key inside each key pair. |
| **Perfect Loop** | Matches the end to the start (values and tangents). Can add `loopOut()`. |
| **Range to Loop** | Sets the work area and/or comp duration to a multiple (LCM) of the loop lengths. |
| **Repeat** | Repeats keys or curves as cycle, offset or ping-pong, either baked or as `loopOut()`. |
| **Reverse** | Reverses values while keeping each ease in place, or mirrors the timing. |
| **Noise Modifier** | Adds or removes a seeded `wiggle()` expression, which then shows as a ghost curve. |

## Accessibility

Midcurve aims for WCAG 2.2 AA inside the panel. The Display button (half-filled circle, top right) sets the theme (follow After Effects, dark or light), the channel colours (standard, or a colour-blind safe set that keeps X, Y and Z apart under red-green and blue-yellow colour blindness) and the interface size (100% to 150%). Text and control colours are derived from your After Effects brightness setting so they keep their contrast, keyboard focus is always visible, and the panel respects the system's reduced-motion setting.

From the keyboard, Shift+Tab moves into the panel's controls and Tab moves between them. A focused tool slider steps 1% with the arrow keys (10% with Shift); Enter applies and Esc cancels. Menus opened with T or V take the arrow keys, Enter and Esc. Tab switches the value and speed graphs while the graph has focus.

## How it maps to After Effects

- An AE ease (speed, influence %) is a cubic Bezier in time/value space: the out handle sits at `(t + inf·Δt, v + speed·inf·Δt)`. 1D and multi-dimensional non-spatial properties (Scale, etc.) have one ease per dimension and are edited directly in the value graph.
- Spatial properties (Position, Anchor Point, Point controls) and colours have one shared ease along the path. Midcurve evaluates them exactly, including spatial Bezier tangents. Their tangents are edited in the speed graph. Use the context menu's **Separate Dimensions** to get independent X/Y curves.
- Keys are written back in one undo group. Retimes rebuild the key list and preserve eases, interpolation, continuity, auto-Bezier, spatial tangents, roving and key labels. Values are clamped to the property's range (e.g. Opacity 0–100).
- Shape-preserving key insertion splits the temporal (and spatial) Bezier with de Casteljau, so adding keys never changes the motion.

## Development

```
extension/
  CSXS/manifest.xml     CEP manifest (panel, AE 22+)
  index.html, css/      panel UI
  js/core/              curve model, Bezier maths, tools, ease clipboard, buffers (pure, unit-tested)
  js/ui/                viewport, renderer, interaction, lattice, widgets
  js/app.js             state, AE sync, edit sessions, panels
  js/bridge.js          CEP evalScript bridge (or in-browser demo)
  jsx/host.jsx          ExtendScript (ES3) host: reads/writes keyframes
  dev/ae-mock.js        strict fake AE DOM for tests and the browser demo
tests/                  node:test suites + Playwright smoke test
```

- `npm test` runs the unit tests: the model, all tools, and `host.jsx` executed end to end against the strict AE mock, plus an ES3-safety check of the host.
- `npm run demo`, then open `http://localhost:8123`, runs the full panel in a browser against a demo comp. `extension/index.html` also opens directly from disk. Outside AE the bridge loads the mock and the real `host.jsx`.
- `npm run e2e` drives the demo in Chromium with Playwright and fails on any page error. It needs Playwright installed.
- Debugging inside AE: `extension/.debug` exposes Chrome DevTools at `http://localhost:8099`.

## Known limitations

- Moving a key on one dimension of a multi-dimensional property retimes all its dimensions, because AE shares key times across a property's dimensions.
- Text, shape paths, markers and other non-numeric properties are skipped.
- Undo and Redo use AE's menu commands, so they act on whatever AE's last action was.

## Credits

Claude generated with direction from Andrew Hoag (@ahoagmedia).

## Support Midcurve

Midcurve is a passion project, and it's free for everyone. No paid tier, no locked features. Maintaining it and building the next round of tools takes time, and support from the people who use it is what lets me keep going. If Midcurve has earned a spot in your workflow and you'd like to chip in, you can buy me a coffee. Totally optional, and thank you either way.

<a href="https://buymeacoffee.com/ahoagmedia"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>

<a href="https://buymeacoffee.com/ahoagmedia"><img src="docs/buymeacoffee-qr.png" width="160" alt="QR code for buymeacoffee.com/ahoagmedia"></a>

## Contributing and contact

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md). Questions, bug reports and licensing concerns: midcurve@ahoagmedia.com.

Official releases are published only on this repository's GitHub Releases page.

## License

Midcurve is free software under the [GNU General Public License v3.0](LICENSE) (GPL-3.0-only). You can use, study, change and share it. If you distribute it or a modified version, paid or free, you must release the full source under the same license.

After Effects is a trademark of Adobe. Midcurve is an independent project and is not affiliated with or endorsed by Adobe.
