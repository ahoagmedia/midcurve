# MIDCURVE TASK LIST
## General
- [ ] Public release prep (from the Midcurve public release plan, Dec 16)
	- [ ] Set the repo social preview image (1280x640).
	- [ ] README: add the case study link and a "Tested on" line (After Effects 26.5.4, Windows 11 Pro).
	- [ ] Remove `docs/screenshot.png` or use it again: nothing links to it since the hero GIF replaced it.
- [ ] Launch media (from the Midcurve public release plan, Dec 16)
	- [ ] Host the browser demo (npm run demo, runs on the AE mock) on GitHub Pages, so people can try Midcurve without After Effects.
	- [ ] Embed browser demo on ahoag.media case study page.
	- [ ] 60-90s demo video with voiceover. Script it from the Demo Night deck's speaker notes.
- [ ] Use one contact email everywhere. README's install section says midcurve@ahoagmedia.com, but its contact section and `CONTRIBUTING.md` say info@ahoagmedia.com. Ask the owner which one before changing it.
- [ ] `npm run e2e` fails in full Google Chrome only because the test server returns 404 for `/favicon.ico`.
- [ ] The v0.9.0 `.zxp` contains a second copy of the extension in an `extension/` subfolder, including `.debug`. Fix the packaging for v0.9.1.

## UX/UI
- [x] Add middle click variable scrubbing levels per Houdini UX on sliders.
- [x] For B,L,H buttons in bottom menu: add Bezier, Linear and Hold keyframe icons for visual reinforcement. 
- [x] Accessibility:
	- [x] Ensure accessibility standards are met for web accessibility standards (WCAG & a11y)
		- [x] https://www.w3.org/WAI/standards-guidelines/wcag/
		- [x] https://www.a11yproject.com/
	- [x] Color modes for light, dark, color blind, etc. Scaling and icon resizing. 
- [x] Connect Claude Skills for Adobe, Design Accessibility
	- [x] https://github.com/adobe/skills

## Functionality
- [ ] Keying sets. Save collections/views of selected keyframes and enable saving/recall for easy access to regularly updated parameters.
- [ ] Customize user interface mode
	- [ ] Ability to reorder top menu sliders and N-panel tool order.
	- [ ] Ability to hide/show tools as needed.
- [ ] Right click menu in graph editor to access N-panel items for easier application/navigation.
- [ ] Implement in-sequence offsetting of curves start / end times, similar to quick offset functionality in After Effects.
- [ ] Blender style shortcuts in graph editor. G - move, R - rotate, S - scale.
