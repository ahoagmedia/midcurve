# Changelog

All notable changes to Midcurve are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.9.1] - 2026-12-22

### Added

- `docs/DECISIONS.md`: the reasoning behind Midcurve's behaviour, its history and open questions. `CLAUDE.md` now names this repository as the single source of truth for development.
- `npm run package` makes the clean copy of the extension that gets signed for a release.

### Fixed

- The `.zxp` no longer carries a second copy of the extension, or the `.debug` file used in development. The v0.9.0 package had both.
- `npm run e2e` passes in full Google Chrome, which asks for a favicon the panel doesn't have.

## [0.9.0] - 2026-12-19

### Added

- GPL-3.0 license, CONTRIBUTING.md and this changelog.
- README sections: why Midcurve, credits, contact, license and trademark note.
- Display menu: theme (follow After Effects, dark, light), colour-blind safe channel colours, and interface size from 100% to 150%. Channel colours are darkened automatically to keep 3:1 on the light graph.
- WCAG 2.2 AA pass: colours derived from the host skin keep text and field contrast at any brightness; keyboard-operable tool sliders and menus; visible focus; toggle states, names and a live region for screen readers; 24px channel-list targets; reduced-motion support.
- After Effects-style keyframe glyphs on the B/L/H interpolation buttons, which also report their pressed state to screen readers.
- Middle-drag step ladder on tool sliders (Houdini-style): pick 10%, 1% or 0.1% steps by height, scrub by width.
- Project Claude Code setup: the `panel-accessibility` skill and the Adobe skills marketplace.

### Changed

- Tab switches the value and speed graphs only while the graph (or nothing) has focus. On any other control it moves focus.
- Renamed the project from Aetween to Midcurve: panel name, menu item (Window › Extensions › Midcurve Graph Editor), extension ID (`com.ahoagmedia.midcurve`), undo group names and package name.

### Features in the first release

- Dockable graph editor with multi-channel colour-coded curves, value and speed graphs, and 3D-style navigation.
- Animation toolbar of tweening sliders: Tween, Blend Neighbor, Blend to Frame, Ease, Amplify, Smooth/Intensify, Noise/Wave, Arcs, Overlap/Time Offset, Reduce/Resample, Randomize and Blend to Buffer.
- One-click command tools, including Align, Distribute, Hold, Mirror, Perfect Loop, Repeat, Reverse and Noise Modifier.
- Lattice cage (2×2 to 5×5), buffer curves, ghost curves for expressions, and an ease clipboard with relative speed.
- Every edit is one After Effects undo step.
