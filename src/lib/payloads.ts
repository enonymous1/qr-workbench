/**
 * Pure payload builders: structured form input in, exact QR payload string out.
 *
 * Every builder returns the literal string that gets encoded, so the UI can
 * show it verbatim before the user downloads anything. No builder truncates,
 * shortens, or rewrites user input beyond the format rules documented here.
 */

export type QrType = 'url' | 'wifi' | 'email' | 'sms' | 'phone' | 'geo';

export interface UrlInput {
  text: string;
}

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

export interface WifiInput {
  ssid: string;
  password: string;
  security: WifiSecurity;
  hidden: boolean;
}

export interface EmailInput {
  address: string;
  subject: string;
  body: string;
}

export interface SmsInput {
  number: string;
  message: string;
}

export interface PhoneInput {
  number: string;
}

export interface GeoInput {
  latitude: string;
  longitude: string;
  label: string;
}

/** URL or plain text: encoded exactly as typed, whitespace trimmed at the edges. */
export function buildUrlPayload(input: UrlInput): string {
  return input.text.trim();
}

/**
 * Escape a value for the WiFi QR format (the de facto ZXing `WIFI:` scheme).
 * Backslash, semicolon, comma, colon, and double quote are backslash-escaped.
 * Backslash must be escaped first or the escapes themselves get re-escaped.
 */
export function escapeWifiValue(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/**
 * `WIFI:T:WPA;S:<ssid>;P:<password>;H:true;;`
 * The password field is omitted for open networks (nopass) and the hidden
 * flag is only present when the network does not broadcast its SSID.
 */
export function buildWifiPayload(input: WifiInput): string {
  const parts = [`T:${input.security}`, `S:${escapeWifiValue(input.ssid.trim())}`];
  if (input.security !== 'nopass') {
    parts.push(`P:${escapeWifiValue(input.password)}`);
  }
  if (input.hidden) {
    parts.push('H:true');
  }
  return `WIFI:${parts.join(';')};;`;
}

/** `mailto:` with percent-encoded subject/body; empty fields are omitted. */
export function buildEmailPayload(input: EmailInput): string {
  const address = input.address.trim();
  const params: string[] = [];
  if (input.subject.trim() !== '') {
    params.push(`subject=${encodeURIComponent(input.subject.trim())}`);
  }
  if (input.body.trim() !== '') {
    params.push(`body=${encodeURIComponent(input.body.trim())}`);
  }
  return params.length > 0 ? `mailto:${address}?${params.join('&')}` : `mailto:${address}`;
}

/**
 * Normalize a phone number for `tel:` / `SMSTO:` payloads: keep a single
 * leading `+`, drop spaces, parentheses, dashes, and dots. Other characters
 * (digits, `*`, `#`) pass through so service codes still work.
 */
export function normalizePhoneNumber(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const stripped = trimmed.replace(/[\s().-]/g, '').replace(/\+/g, '');
  return hasPlus ? `+${stripped}` : stripped;
}

/** `SMSTO:<number>:<message>`; the message part is omitted when empty. */
export function buildSmsPayload(input: SmsInput): string {
  const number = normalizePhoneNumber(input.number);
  const message = input.message.trim();
  return message !== '' ? `SMSTO:${number}:${message}` : `SMSTO:${number}`;
}

/** `tel:<number>` with the number normalized as above. */
export function buildPhonePayload(input: PhoneInput): string {
  return `tel:${normalizePhoneNumber(input.number)}`;
}

/**
 * `geo:<lat>,<lon>` (RFC 5870), with `?q=<label>` appended when a label is
 * given. Coordinates are passed through as typed so the user controls
 * precision; the UI validates that they parse as numbers in range.
 */
export function buildGeoPayload(input: GeoInput): string {
  const base = `geo:${input.latitude.trim()},${input.longitude.trim()}`;
  const label = input.label.trim();
  return label !== '' ? `${base}?q=${encodeURIComponent(label)}` : base;
}

/** Sensible download filename per type, derived from the payload's subject. */
export function suggestFilename(type: QrType, detail: string, extension: 'png' | 'svg'): string {
  const slug =
    detail
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || type;
  return `qr-${type}-${slug}.${extension}`;
}
