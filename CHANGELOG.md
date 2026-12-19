# Changelog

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
