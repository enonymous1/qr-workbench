# QR Workbench

A client-side **QR code generator and inspector with exact payload
preview and local decode verification**, built for GitHub Pages. Make URL,
WiFi, email, SMS, phone, and location codes that never expire, see the
literal text encoded in the code before you download it, and get proof the
rendered code scans back to that exact payload. Or drop in an image of a
code someone handed you and inspect what it does and what warning signs it
carries, without opening anything.

![100% client-side](https://img.shields.io/badge/client--side-100%25-F59E0B)
![No tracking](https://img.shields.io/badge/tracking-none-15803D)
![MIT](https://img.shields.io/badge/license-MIT-blue)

**Live site:** https://enonymous1.github.io/qr-workbench/

## Screenshots

Captured from the production build with the same seeded fictional data.
Mobile shots use Playwright device emulation (Pixel 7 descriptor), not a
real device; see `screenshots/manifest.json` for device, viewport, DPR,
touch, and user agent per shot.

| Desktop, light | Desktop, dark |
| --- | --- |
| ![Desktop light](screenshots/desktop-light.png) | ![Desktop dark](screenshots/desktop-dark.png) |

| Mobile, light (emulated) | Mobile, dark (emulated) |
| --- | --- |
| ![Mobile light](screenshots/mobile-light.png) | ![Mobile dark](screenshots/mobile-dark.png) |

| WiFi form with payload preview | Contrast guard blocking a download |
| --- | --- |
| ![WiFi form](screenshots/wifi-desktop-light.png) | ![Contrast warning](screenshots/contrast-desktop-dark.png) |

| Inspect report, light (sample) | Inspect report, dark (sample) |
| --- | --- |
| ![Inspect tab, light](screenshots/inspect-desktop-light.png) | ![Inspect tab, dark](screenshots/inspect-desktop-dark.png) |

| Background reference, light | Background reference, dark |
| --- | --- |
| ![Background tab, light](screenshots/background-desktop-light.png) | ![Background tab, dark](screenshots/background-desktop-dark.png) |

Inspect report on mobile, light (emulated, same sample):

<img src="screenshots/inspect-mobile-light.png" alt="Inspect tab on mobile, light (emulated)" width="360">

## Features

- **Six structured types:** URL/text, WiFi (SSID, password, WPA/WEP/open,
  hidden network), email (address, subject, body), SMS, phone, and geo
  location with optional label. Contact QR codes live in the sibling tool,
  [vCard Workbench](https://enonymous1.github.io/vcard-workbench/), linked
  from the page.
- **Exact payload preview:** the literal string being encoded, updated
  live, with a copy button. No shortening, no redirect, no surprises.
- **Local verify:** after every change, the rendered code is decoded in
  the browser (jsQR) and compared with the payload character for
  character. Pass and fail are shown inline.
- **Capacity meter:** payload bytes against the maximum at the chosen
  error-correction level, plus the resulting QR version and module count.
  Over-capacity payloads produce a clear error, never silent truncation.
- **Error correction picker** (L/M/Q/H) with plain-language guidance.
- **Enforced quiet zone:** the blank border scanners need, 4 modules
  minimum, in preview and exports alike.
- **Contrast guard:** foreground/background contrast is computed live.
  Downloads are blocked below 3.0:1 and for inverted light-on-dark codes,
  which many phone scanners refuse; 3.0 to 4.5:1 warns.
- **Downloads:** PNG at 256/512/1024/2048 px and SVG, with filenames
  derived from the code's subject.
- **Light/Dark/Auto theme** following the OS by default, one amber
  palette, themed scrollbars. The QR preview always renders on its chosen
  background so it stays scannable in either theme.
- **Inspect tab** (`#inspect`): drop, paste, or pick an image of a QR code
  and get a local report: what it does (payload classified and parsed into
  plain fields, including WiFi, contact, calendar, and EMVCo-style payment
  payloads), how it is built (payload size, QR version, grid, quiet zone
  and contrast estimates), and whether to trust it (shortener/redirector
  hosts, punycode, IP hosts, embedded credentials, plain http, odd ports,
  brand impersonation patterns, open or WEP WiFi, premium-rate number
  patterns, payment checksum). Decoded links are defanged and never
  clickable, there is no open-anyway button, and the report states plainly
  that a QR code cannot be certified legitimate. Fictional samples show
  the report without a file. The image never leaves the tab.
- **Background tab** (`#background`): a condensed, source-checked reference
  on QR history, how the symbology works, static vs dynamic codes, global
  usage (payments, GS1 Sunrise 2027, EU battery passport), quishing
  defenses, and alternatives, with primary sources linked.

## Privacy

**Everything runs in your browser. There are no network calls, trackers,
or analytics, and no user data ever leaves the page.** That includes WiFi
passwords. The page ships a Content Security Policy with
`connect-src 'none'` (plus `form-action`, `base-uri`, `object-src`,
`frame-src`, `worker-src`, `media-src`, and `manifest-src` all set to
`'none'`, and `script-src 'self'` with one sha256 hash allowlisting the
JSON-LD structured-data block, which is data rather than executed code),
so the browser itself blocks egress; guard tests keep it that way and
recompute the hash. Fonts are the system stack and every library is
bundled: no CDN assets, so the zero-external-calls claim holds offline
too.

Static codes are the point: the payload lives inside the code, so it
cannot expire, hit a scan limit, or be switched off by a subscription.
The trade-off is that a printed static code cannot be edited or counted,
so proofread the payload preview before printing.

## Prerequisites

- Node.js 24+ and npm 10+

## Development

```bash
npm ci
npm run dev          # local dev server (CSP blocks HMR; refresh manually)
npm test             # vitest unit tests (payloads, inspect, capacity, contrast, guards)
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + production static build into dist/
npm run preview      # serve the production build locally
npm run screenshots  # recapture the README gallery (build first)
```

## Deployment (GitHub Pages)

The site is a static build (`dist/`, relative asset paths via
`base: './'` in `vite.config.ts`), so it works at
`username.github.io/repo-name/`, under a custom domain, and in local
preview with no hardcoded repo name. Vite content-hashes every JS/CSS
asset filename, which is the cache-busting mechanism for returning
browsers; a guard test asserts the built page references hashed assets.

1. Create the repository (for example `enonymous1/qr-workbench`).
2. **One-time step:** in the repo, go to **Settings, then Pages, then
   Build and deployment, then Source** and select **GitHub Actions**.
   Do this before the first push, or the first deploy run fails and
   needs a re-run after the setting is fixed.
3. Push `main`. `.github/workflows/deploy.yml` runs test, build, and
   deploy as three separate jobs (see `docs/workflows.md`).

## Project structure

```
index.html                  # page shell, CSP meta, SEO meta, forms, preview, Inspect, Background
public/                     # og-image.png social card + sitemap.xml, copied to dist/ as-is
src/
  main.ts                   # UI wiring, theme, rendering, verify, inspect, downloads
  style.css                 # Tailwind v4 + amber/stone theme tokens
  lib/
    payloads.ts             # pure payload builders (WiFi escaping lives here)
    inspect.ts              # pure payload parsers, risk rules, defanging
    capacity.ts             # byte capacities per error-correction level
    contrast.ts             # WCAG contrast math and the download guard
    *.test.ts               # unit tests, including CSP/copy/link guards
scripts/
  capture-screenshots.mjs   # gallery capture with device descriptors
screenshots/                # README gallery + manifest.json
docs/workflows.md           # every workflow/action, vendor, link, usage
```

## Tech stack

- Vite 7 + TypeScript 5 (strict) + Tailwind CSS v4, vanilla ES modules,
  no framework.
- `qrcode` for generation, `jsqr` for local decode verification and
  inspection, and `lucide` for icons, all bundled with no CDN.
- `vitest` for unit tests, `playwright-core` for screenshot capture.

## Known limitations

- Static codes cannot be edited or scan-counted after printing. That is
  the deliberate trade for never expiring.
- Very dense codes (long payloads at high error correction) may fail the
  local decode check at preview resolution even when a good phone camera
  could read a large print. The verify message says so and suggests
  shortening the payload or lowering error correction.
- WiFi QR codes contain the password in plain text by design. Anyone who
  scans the code can read it; only share networks you mean to share.
- Inspect reads standard square QR codes from images (no camera scanning
  yet, and no Micro QR or other specialty formats). HEIC photos depend on
  browser support. The error-correction level is not readable from an
  image with the bundled decoder, so the report says so instead of
  guessing; quiet zone and contrast figures are labelled estimates.
- No calendar-event type yet, and no batch generation. Contact codes are
  intentionally handled by vCard Workbench instead of duplicated here.
