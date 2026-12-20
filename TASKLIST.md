# MIDCURVE TASK LIST
## General
- [ ] Test
- [ ] Renaming/branding
- [ ] Add a "bug report" option in menu, email to an alias @ahoagmedia.com account.
	- [ ] G-suite: setup info@ahoagmedia.com email alias.
- [ ] Public release prep (from the Midcurve public release plan, Dec 16)
	- [x] Decide license. package.json says MIT, but there's no LICENSE file yet.
	- [x] Decide the first release version. Manifest and package.json say 1.0.0; v0.9.0 beta suggested.
	- [x] Push any newer local work, so GitHub has the latest code before going public.
	- [x] Rename the default branch from claude/relaxed-hamilton-giia5h to main.
	- [x] Add the LICENSE file.
	- [x] Add *.p12 and *.pfx to .gitignore, so a signing certificate can't be committed.
	- [x] Add a GitHub Actions workflow that runs npm test, plus a README badge.
	- [x] Add issue templates for bug reports and feature requests.
	- [x] Add CONTRIBUTING.md and CHANGELOG.md.
	- [ ] README: hero GIF, case study link, "Tested on" line (AE versions and OS), License section, credits, built with Claude Code note.
	- [x] README: add the "AE vs Houdini/Blender" comparison table from the Demo Night deck's Problem slide.
	- [x] Sign a .zxp and attach it to a GitHub Release, with ZXP installer steps.
	- [ ] Set the repo description, topics and social preview image (1280x640).
	- [ ] Install from the Release on a clean machine.
	- [ ] Make the repo public.
- [ ] Launch media (from the Midcurve public release plan, Dec 16)
	- [ ] README GIF, 10-15s, cut from the case study hero loop.
	- [ ] Social preview image from the Demo Night deck cover or panel screenshot.
	- [ ] Host the browser demo (npm run demo, runs on the AE mock) on GitHub Pages, so people can try Midcurve without After Effects.
	- [ ] 60-90s demo video with voiceover. Script it from the Demo Night deck's speaker notes.
	- [ ] LinkedIn carousel from Demo Night deck slides (Problem, Brief, Timeline, Notes, Tween, Takeaways).
	- [x] Release notes for the first release.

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
- [ ] Blender style shortcuts in graph editor. G - move, R - rotate, S - scale.
