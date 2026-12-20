# CLAUDE.md

Midcurve is a dockable graph editor and animation toolbar for After Effects, built as a CEP panel. The extension lives in `extension/`, and `README.md` covers features, layout and architecture.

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
