# AGENTS.md

QR Workbench is a static GitHub Pages QR code generator and inspector (Vite + TypeScript
strict + Tailwind v4, vanilla ES modules) whose defining claim is that it
is 100% client-side: payloads, including WiFi passwords, never leave the
browser tab.

## Commands

- Install: `npm ci` (Node 24, npm 10+)
- Dev/run: `npm run dev` (the CSP blocks Vite HMR websockets by design;
  the page still loads, refresh manually)
- Test: `npm test` · Single test: `npx vitest run src/lib/payloads.test.ts`
- Typecheck/build: `npm run typecheck` · `npm run build`
- Screenshots: `npm run build` then `npm run screenshots` (needs a local
  Chromium; see `scripts/capture-screenshots.mjs`)

Done means: typecheck, full test suite, and production build pass on the
exact tree being delivered, reported with real numbers. Never claim a
gate passed without running it.

## Boundaries

Always:
- Keep payload builders pure functions in `src/lib/` with unit tests;
  the UI shows the exact payload string before download.
- Keep the CSP in `index.html` at `connect-src 'none'` with the other
  egress directives tight; guard tests in `src/lib/guards.test.ts`
  enforce it, plus no-network-API, external-link, and copy rules.
- Enforce the quiet zone minimum of 4 modules and the contrast guard
  (block below 3.0:1 and inverted light-on-dark) in code, not just copy.
- Seed/demo values stay fictional (example.com, 555 numbers).
- Inspect never renders a decoded URL as a clickable link and never
  certifies a code as safe or legitimate; risk copy stays in
  "no obvious warning signs" language, and metadata values are only
  shown when actually obtained (ECC level is not readable via jsQR).
- Background tab claims stay source-checked: dated figures carry their
  date, new claims need a primary source in the Sources list, and anything
  unsourceable gets dropped rather than published.

Ask first:
- Adding a dependency, a new QR type, or any feature that stores user
  input (history, saved codes) or sends it anywhere.
- Deploy or release steps; the maintainer pushes and publishes.

Never:
- Edit `dist/` or `node_modules/`; commit secrets or `.env` files.
- Weaken the guard tests, contrast thresholds, or capacity limits to go
  green; never silently truncate an over-capacity payload.
- Add analytics, a URL shortener, or a "dynamic" redirect mode. Static,
  never-expiring codes are the product.
- Use em dashes in UI copy, README, or docs (guard-tested).

## Further context

- `README.md`: features, privacy claim, deployment steps; keep truthful
  when behavior changes.
- `docs/workflows.md`: read before touching `.github/workflows/`;
  the test/build/deploy job split is load-bearing.
- `screenshots/manifest.json`: device and viewport record for the README
  gallery; regenerate shots with the same seeded data after UI changes.
