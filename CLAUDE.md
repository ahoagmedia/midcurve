# CLAUDE.md

Midcurve is a dockable graph editor and animation toolbar for After Effects, built as a CEP panel. The extension lives in `extension/`, and `README.md` covers features, layout and architecture.

## Single source of truth

This repository is where Midcurve development lives. A decision, rule or task made anywhere else (a chat, a Claude project, a doc) counts once it's written here.

| What | Where |
| --- | --- |
| Rules for working on the code | `CLAUDE.md` |
| Why things work the way they do, project history, open questions | `docs/DECISIONS.md` |
| What's next | `TASKLIST.md` |
| What changed for users | `CHANGELOG.md`, under "Unreleased" |
| Features, tools, shortcuts and architecture | `README.md` |
| Local setup and release steps | `CONTRIBUTING.md` |
| Accessibility rules | `.claude/skills/panel-accessibility/` |

- Read `docs/DECISIONS.md` before changing how a tool, shortcut or default behaves.
- When the owner makes a decision, or corrects something in a way that should hold next time, record it in the matching file in the same commit as the work.
- Treat everything committed here as public. Launch plans, contacts, and personal or business notes go in `CLAUDE.local.md`, which is gitignored.

## Task list

`TASKLIST.md` at the repo root is the owner's running task list. Keep it current:

- When you finish a task on the list, tick it (`- [ ]` → `- [x]`) in the same commit as the work. Tick a parent item only when all its sub-items are done.
- When the owner designates a new task, add it under the matching heading (General, UX/UI or Functionality) in the existing `- [ ]` format. Use tab-indented sub-items for steps, and only add a new heading if none fits.
- Don't reword, reorder or remove the owner's items. If a task turns out to be done already, or no longer applies, say so instead of deleting it.

## Working on the code

- `npm test` runs the unit tests (model, tools, and `jsx/host.jsx` against the AE mock). `npm run e2e` drives the browser demo with Playwright. Run both before pushing.
- `extension/jsx/host.jsx` is ExtendScript (ES3). It can't use arrow functions, `let`/`const`, template literals, ES5 array helpers or `JSON`, and a test enforces this.
- `extension/dev/ae-mock.js` is a strict fake of the AE scripting DOM. When AE behaves in a way the mock doesn't, add the behaviour to the mock (see `AEMock.quirks`) and cover it with a test.
- Reference for the AE scripting API: https://ae-scripting.docsforadobe.dev/
- There's no build step. Panel scripts attach to the global `AT` namespace and load via `<script>` tags in `extension/index.html`.
- Use the `panel-accessibility` skill (`.claude/skills/panel-accessibility/`) for any change to the panel's UI, colours, themes, sizing, or keyboard and pointer handling. Its contrast script checks colour pairs.
- The mock isn't After Effects. When a change touches the host, keyboard, focus, pointer handling or theming, say it hasn't been tested in After Effects and list what the owner should check there.
- The version number lives in four places: `ExtensionBundleVersion` and the `Extension` `Version` in `extension/CSXS/manifest.xml`, `VERSION` in `extension/jsx/host.jsx`, and `package.json`. Change them together, following "Releasing" in `CONTRIBUTING.md`.
- Never commit a signing certificate (`*.p12`, `*.pfx`) or its password.

## Commits, pull requests and releases

- Commit messages, PR titles and PR descriptions carry no links to Claude sessions or projects and no earlier project names.
- Repository settings are the owner's to change: description, topics, Sponsorships, social preview and visibility.
- Every Release's notes end with this line: "Midcurve is free and always will be. If it helps your work, you can support it at buymeacoffee.com/ahoagmedia."
