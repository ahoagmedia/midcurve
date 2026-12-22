# Contributing to Midcurve

Thanks for your interest in Midcurve. Bug reports, ideas and pull requests are welcome.

For questions, bug reports or licensing concerns, email midcurve@ahoagmedia.com.

## Reporting a bug

Open a GitHub issue, or email midcurve@ahoagmedia.com. Please include:

- your After Effects version and operating system,
- what you did, what you expected, and what happened,
- a screenshot or short screen recording if you can.

## Running it locally

- `npm test` runs the unit tests: the curve model, every tool, and `extension/jsx/host.jsx` against the AE mock.
- `npm run e2e` drives the browser demo with Playwright. It needs Playwright installed.
- `npm run demo`, then open `http://localhost:8123`, runs the full panel in a browser against a demo comp.
- `scripts/install-dev.sh` (macOS) or `scripts/install-dev.ps1` (Windows) installs the panel into After Effects for development.

Run both `npm test` and `npm run e2e` before opening a pull request.

## Code rules

- `extension/jsx/host.jsx` is ExtendScript (ES3). It can't use arrow functions, `let`/`const`, template literals, ES5 array helpers or `JSON`. A test enforces this.
- `extension/dev/ae-mock.js` is a strict fake of the After Effects scripting DOM. When After Effects behaves in a way the mock doesn't, add the behaviour to the mock (see `AEMock.quirks`) and cover it with a test.
- There's no build step. Panel scripts attach to the global `AT` namespace and load via `<script>` tags in `extension/index.html`.
- `docs/DECISIONS.md` explains why existing behaviour is the way it is. Read it before changing a tool, shortcut or default.
- `TASKLIST.md` is the project's task list. If your change finishes an item, tick it in the same commit.
- Reference for the After Effects scripting API: https://ae-scripting.docsforadobe.dev/

## Working with Claude Code

- `.claude/skills/panel-accessibility/` holds the panel's accessibility rules (WCAG 2.2 AA, adapted to a CEP panel) and a contrast checker: `node .claude/skills/panel-accessibility/scripts/contrast.mjs '#8d8d8d' '#2b2b2b'`. Claude Code loads the skill when a change touches the panel's UI, colours or keyboard handling.
- `.claude/settings.json` registers Adobe's skills marketplace (`adobe/skills`). It installs nothing on its own. To search developer.adobe.com from Claude Code, run `/plugin install adobe-for-developers@adobe-skills`; it signs in with an Adobe account in your browser, so it doesn't work in cloud sessions.

## Pull requests

- Keep each pull request to one change, and describe what a user would see before and after.
- Add or update tests for behaviour changes.
- Add a line under "Unreleased" in `CHANGELOG.md`.

## License

Midcurve is licensed under the GNU General Public License v3.0 (GPL-3.0-only). By contributing, you agree that your contribution is licensed under the same terms.

## Releasing (maintainers)

1. Update the version in `extension/CSXS/manifest.xml` (both `ExtensionBundleVersion` and the `Extension` `Version`), `VERSION` in `extension/jsx/host.jsx`, and `package.json`.
2. Move the "Unreleased" notes in `CHANGELOG.md` under the new version and date.
3. Run `npm run package`. It rebuilds `dist/midcurve` from scratch as a clean copy of `extension/`, without `.debug`. Don't copy the folder by hand.
4. Sign `dist/midcurve` with `ZXPSignCmd` and a timestamp, and verify the result.
5. Create a GitHub Release with a `vX.Y.Z` tag and attach the `.zxp`.

Never commit a signing certificate (`*.p12`, `*.pfx`) or its password. `.gitignore` excludes certificate files.
