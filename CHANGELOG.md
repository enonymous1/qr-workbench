# Changelog

## 0.2.2 (2026-12-19)

- Discoverability only, no behavior change: canonical link, Open Graph
  and Twitter card meta, a 1200x630 `og-image.png` social card derived
  from the desktop dark screenshot (shipped from `public/` at a stable
  URL), light and dark `theme-color` meta matching the page backgrounds,
  and a `sitemap.xml` listing the root URL only (the hash tabs are not
  separate URLs). JSON-LD `WebApplication` structured data ships with
  its exact block allowlisted in the CSP by sha256 hash, so `script-src`
  stays `'self'` with no `'unsafe-inline'`; a guard test recomputes the
  hash and parses the JSON. No robots meta: index and follow are the
  default, so it would add nothing.

## 0.2.1 (2026-12-19)

- Docs and screenshot parity only, no behavior change: README gallery
  gains the Inspect report in dark desktop and on mobile (Pixel 7
  emulation) plus the Background tab in dark desktop, captured with the
  same seeded fictional data; README Privacy section CSP directive list
  now matches the page exactly.

## 0.2.0 (2026-12-19)

- Inspect tab (`#inspect`): drop, paste, or pick an image of a QR code and
  get a local report in three parts: what it does (payload classified and
  parsed into plain fields: URL, WiFi, contact, email, SMS, phone, geo,
  calendar, payment), how it is built (payload size, QR version, grid,
  quiet zone and contrast estimates), and whether to trust it (shortener
  and redirector hosts, punycode, IP hosts, embedded credentials, plain
  http, odd ports, brand impersonation patterns, open or WEP WiFi,
  premium-rate number patterns, payment checksum). Decoded links are shown
  defanged and are never clickable; there is no open-anyway button. The
  report states plainly that QR codes carry no signature or sender and
  cannot be certified legitimate. WiFi passwords are masked behind a
  reveal toggle. Two fictional samples (shortened link, open WiFi) show
  the report without a file. The image never leaves the tab.
- Background quishing section now links to the Inspect tab.


## 0.1.1 (2026-12-18)

- Background tab: a condensed, source-checked reference on QR code history,
  how the symbology works, static vs dynamic codes, global usage (payments,
  GS1 Sunrise 2027, EU battery passport), quishing defenses, and QR codes
  vs alternative carriers, with a curated sources list. Hash-routed at
  `#background` so it is linkable; the generator stays the front door.
- Preview honesty fix: the checkerboard mat behind the QR preview implied a
  transparent background, but downloads have a solid background. The mat is
  now plain and solid; what the preview shows is what downloads.
- Column balance: on desktop the form and info cards stack in the left
  column beside the preview panel (which now sticks while scrolling), and
  the type pills use a 3-column grid so Location no longer wraps alone.
  Mobile order is unchanged: form, preview, info.

## 0.1.0 (2026-12-18)

- Initial release: client-side QR generator for URL/text, WiFi, email, SMS,
  phone, and geo codes, with exact payload preview, capacity meter,
  error-correction picker, enforced quiet zone, contrast guard, PNG/SVG
  downloads, and local decode verification. Contact codes link out to
  vCard Workbench.
