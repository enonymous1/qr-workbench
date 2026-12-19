/**
 * Pure payload inspection: classify a decoded QR payload, parse it into
 * plain fields, and assess risk signals. No DOM, no network, no guessing:
 * anything not actually in the payload is labelled unknown, and the risk
 * summary never certifies a code as safe (QR codes carry no signature or
 * sender, so legitimacy cannot be proven from the code alone).
 */

export type PayloadKind =
  | 'url'
  | 'wifi'
  | 'contact'
  | 'email'
  | 'sms'
  | 'phone'
  | 'geo'
  | 'calendar'
  | 'payment'
  | 'text'
  | 'unknown';

export interface PayloadField {
  label: string;
  value: string;
  /** Mask in the UI behind a reveal toggle (the WiFi password). */
  sensitive?: boolean;
}

export interface ParsedPayload {
  kind: PayloadKind;
  /** Short human label, e.g. "Web link (URL)". */
  label: string;
  /** One or two sentences: what scanning this code would do. */
  summary: string;
  fields: PayloadField[];
  /** The exact decoded string, always shown verbatim in the UI. */
  raw: string;
}

export type RiskSeverity = 'info' | 'caution' | 'warning';

export interface RiskFinding {
  severity: RiskSeverity;
  title: string;
  detail: string;
}

export interface RiskAssessment {
  /** Worst severity present, or 'none' when no finding fired. */
  level: 'none' | RiskSeverity;
  headline: string;
  findings: RiskFinding[];
}

/* ------------------------------------------------------------ WiFi parse */

/** Split a `WIFI:` body on unescaped semicolons, keeping escapes intact. */
function splitWifiFields(body: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) {
      current += ch + body[i + 1];
      i += 1;
    } else if (ch === ';') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current !== '') parts.push(current);
  return parts;
}

/** Inverse of escapeWifiValue in payloads.ts. */
export function unescapeWifiValue(value: string): string {
  return value.replace(/\\(.)/g, '$1');
}

function parseWifi(raw: string): ParsedPayload {
  const fields = new Map<string, string>();
  for (const part of splitWifiFields(raw.slice('WIFI:'.length))) {
    const colon = part.indexOf(':');
    if (colon > 0) fields.set(part.slice(0, colon).toUpperCase(), part.slice(colon + 1));
  }
  const ssid = unescapeWifiValue(fields.get('S') ?? '');
  const securityRaw = (fields.get('T') ?? '').trim();
  const security =
    securityRaw === '' || /^nopass$/i.test(securityRaw)
      ? 'Open (no password)'
      : securityRaw.toUpperCase();
  const hidden = /^(true|1)$/i.test((fields.get('H') ?? '').trim());
  const password = fields.has('P') ? unescapeWifiValue(fields.get('P') as string) : null;

  const out: PayloadField[] = [
    { label: 'Network name (SSID)', value: ssid || '(empty)' },
    { label: 'Security', value: security },
    { label: 'Hidden network', value: hidden ? 'Yes' : 'No' },
  ];
  if (password !== null) {
    out.push({ label: 'Password', value: password, sensitive: true });
  }
  return {
    kind: 'wifi',
    label: 'WiFi network join',
    summary:
      'Scanning offers to join this WiFi network. The network name and password travel inside the code in plain text, so anyone holding the code can read them.',
    fields: out,
    raw,
  };
}

/* --------------------------------------------------------- contact parse */

function unfoldVcardLines(raw: string): string[] {
  return raw
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r\n|\n|\r/);
}

function unescapeVcardValue(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim();
}

const VCARD_LABELS: Record<string, string> = {
  FN: 'Name',
  ORG: 'Organization',
  TITLE: 'Title',
  TEL: 'Phone',
  EMAIL: 'Email',
  URL: 'Website',
  ADR: 'Address',
  BDAY: 'Birthday',
  NICKNAME: 'Nickname',
  NOTE: 'Note',
};

function parseVcard(raw: string): ParsedPayload {
  const fields: PayloadField[] = [];
  let version = '';
  for (const line of unfoldVcardLines(raw)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).split(';')[0].toUpperCase();
    const value = line.slice(colon + 1);
    if (name === 'VERSION') version = value.trim();
    else if (name === 'N' && !fields.some((f) => f.label === 'Name')) {
      const parts = value.split(';').map(unescapeVcardValue).filter(Boolean);
      if (parts.length > 0) {
        // N is Family;Given;Additional;Prefix;Suffix. Present Given first.
        const display = [parts[1], parts[0]].filter(Boolean).join(' ') || parts.join(' ');
        fields.push({ label: 'Name', value: display });
      }
    } else if (VCARD_LABELS[name]) {
      const cleaned =
        name === 'ADR'
          ? value.split(';').map(unescapeVcardValue).filter(Boolean).join(', ')
          : unescapeVcardValue(value);
      if (cleaned !== '') fields.push({ label: VCARD_LABELS[name], value: cleaned });
    }
  }
  if (version !== '') fields.push({ label: 'vCard version', value: version });
  return {
    kind: 'contact',
    label: 'Contact card (vCard)',
    summary:
      'Scanning offers to save this contact. The details are plain text inside the code; nothing is fetched from a server, and nothing verifies that the person named actually issued it.',
    fields,
    raw,
  };
}

const MECARD_LABELS: Record<string, string> = {
  N: 'Name',
  TEL: 'Phone',
  EMAIL: 'Email',
  URL: 'Website',
  ADR: 'Address',
  ORG: 'Organization',
  TITLE: 'Title',
  BDAY: 'Birthday',
  NOTE: 'Note',
  NICKNAME: 'Nickname',
};

function parseMecard(raw: string): ParsedPayload {
  const fields: PayloadField[] = [];
  for (const part of splitWifiFields(raw.slice('MECARD:'.length))) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const name = part.slice(0, colon).toUpperCase();
    const value = unescapeWifiValue(part.slice(colon + 1)).trim();
    if (MECARD_LABELS[name] && value !== '') {
      fields.push({
        label: MECARD_LABELS[name],
        value: name === 'N' ? value.replace(/,/g, ' ').trim() : value,
      });
    }
  }
  return {
    kind: 'contact',
    label: 'Contact card (MECARD)',
    summary:
      'Scanning offers to save this contact. MECARD is a compact contact format; the details are plain text inside the code and nothing verifies who issued it.',
    fields,
    raw,
  };
}

/* -------------------------------------------------------- calendar parse */

function formatIcsDate(value: string): string {
  const match = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!match) return value.trim();
  const [, y, mo, d, h, mi, , z] = match;
  const date = `${y}-${mo}-${d}`;
  if (h === undefined) return date;
  return `${date} ${h}:${mi}${z ? ' UTC' : ' (local time as written)'}`;
}

function parseCalendar(raw: string): ParsedPayload {
  const wanted: Record<string, string> = {
    SUMMARY: 'Event',
    DTSTART: 'Starts',
    DTEND: 'Ends',
    LOCATION: 'Location',
    DESCRIPTION: 'Description',
    ORGANIZER: 'Organizer',
  };
  const fields: PayloadField[] = [];
  for (const line of unfoldVcardLines(raw)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).split(';')[0].toUpperCase();
    if (!wanted[name]) continue;
    let value = unescapeVcardValue(line.slice(colon + 1));
    if (name === 'DTSTART' || name === 'DTEND') value = formatIcsDate(value);
    if (name === 'ORGANIZER') value = value.replace(/^mailto:/i, '');
    if (value !== '') fields.push({ label: wanted[name], value });
  }
  return {
    kind: 'calendar',
    label: 'Calendar event',
    summary: 'Scanning offers to add this event to a calendar.',
    fields,
    raw,
  };
}

/* --------------------------------------------------------- payment parse */

/**
 * EMVCo merchant-presented payloads are TLV: 2-digit tag, 2-digit length,
 * value. They start with tag 00 ("01") and end with tag 63, a CRC16-CCITT
 * checksum over everything up to and including "6304".
 */
export function parseEmvTlv(raw: string): Map<string, string> | null {
  if (!raw.startsWith('000201')) return null;
  const tags = new Map<string, string>();
  let i = 0;
  while (i + 4 <= raw.length) {
    const tag = raw.slice(i, i + 2);
    const length = Number(raw.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || Number.isNaN(length) || i + 4 + length > raw.length) {
      return null;
    }
    tags.set(tag, raw.slice(i + 4, i + 4 + length));
    i += 4 + length;
    if (tag === '63') break;
  }
  return i === raw.length && tags.has('63') ? tags : null;
}

/** CRC-16/CCITT-FALSE, the EMVCo checksum. */
export function crc16Ccitt(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parsePayment(raw: string, tags: Map<string, string>): ParsedPayload {
  const fields: PayloadField[] = [];
  const initiation = tags.get('01');
  if (initiation) {
    fields.push({
      label: 'Code type',
      value:
        initiation === '12'
          ? 'Dynamic (single use, amount usually fixed)'
          : 'Static (reusable, payer enters amount)',
    });
  }
  if (tags.get('59')) fields.push({ label: 'Merchant name (as encoded)', value: tags.get('59') as string });
  if (tags.get('60')) fields.push({ label: 'Merchant city (as encoded)', value: tags.get('60') as string });
  if (tags.get('58')) fields.push({ label: 'Country', value: tags.get('58') as string });
  if (tags.get('53')) fields.push({ label: 'Currency code (ISO 4217 numeric)', value: tags.get('53') as string });
  if (tags.get('54')) fields.push({ label: 'Amount (as encoded)', value: tags.get('54') as string });
  const crcOk = crc16Ccitt(raw.slice(0, -4)) === (tags.get('63') as string).toUpperCase();
  fields.push({
    label: 'Checksum',
    value: crcOk
      ? 'Valid: the payload is internally consistent (this proves nothing about who made it)'
      : 'Invalid: the payload does not match its own checksum',
  });
  return {
    kind: 'payment',
    label: 'Payment code (EMVCo-style)',
    summary:
      'This looks like an EMVCo merchant payment payload, the family behind many national QR payment schemes. Scanning it in a banking or wallet app would start a payment to the merchant named below. Field meanings beyond name, amount, and currency vary by scheme, so only the reliably standard fields are shown.',
    fields,
    raw,
  };
}

/* ------------------------------------------------------------- URL parse */

export function tryParseUrl(raw: string): URL | null {
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

function parseUrl(raw: string, url: URL): ParsedPayload {
  const fields: PayloadField[] = [
    { label: 'Destination (defanged, not a link)', value: defangUrl(raw.trim()) },
    { label: 'Host', value: url.hostname },
    { label: 'Scheme', value: url.protocol.replace(':', '') },
  ];
  if (url.pathname !== '/' && url.pathname !== '') {
    fields.push({ label: 'Path', value: url.pathname });
  }
  if (url.search) fields.push({ label: 'Query string', value: url.search });
  return {
    kind: 'url',
    label: 'Web link (URL)',
    summary:
      'Scanning would open this address in a browser. The destination is shown defanged below and is deliberately not clickable here; copy it only if you decide you trust it.',
    fields,
    raw,
  };
}

/**
 * Defang a URL for safe display: hxxps scheme and [.] in the host, so it
 * cannot be clicked or auto-linked by anything that renders the report.
 */
export function defangUrl(raw: string): string {
  const url = tryParseUrl(raw);
  if (!url) return raw.replace(/\./g, '[.]');
  const scheme = url.protocol.replace('http', 'hxxp').replace(':', '');
  const host = url.hostname.replace(/\./g, '[.]');
  const port = url.port ? `:${url.port}` : '';
  const auth = url.username ? `${url.username}${url.password ? ':***' : ''}@` : '';
  return `${scheme}://${auth}${host}${port}${url.pathname}${url.search}${url.hash}`;
}

/* ------------------------------------------------------------- classify */

export function parsePayload(rawInput: string): ParsedPayload {
  const raw = rawInput;
  const trimmed = raw.trim();

  if (/^WIFI:/i.test(trimmed)) return parseWifi(trimmed);
  if (/^BEGIN:VCARD/i.test(trimmed)) return parseVcard(trimmed);
  if (/^MECARD:/i.test(trimmed)) return parseMecard(trimmed);
  if (/^BEGIN:(VCALENDAR|VEVENT)/i.test(trimmed)) return parseCalendar(trimmed);

  const emv = parseEmvTlv(trimmed);
  if (emv) return parsePayment(trimmed, emv);

  if (/^mailto:/i.test(trimmed)) {
    const url = tryParseUrl(trimmed);
    const fields: PayloadField[] = [];
    if (url) {
      fields.push({ label: 'To', value: decodeURIComponent(url.pathname) });
      const subject = url.searchParams.get('subject');
      const body = url.searchParams.get('body');
      if (subject) fields.push({ label: 'Subject', value: subject });
      if (body) fields.push({ label: 'Body', value: body });
    }
    return {
      kind: 'email',
      label: 'Email',
      summary: 'Scanning opens a mail app with this message prefilled. Nothing sends until the person taps send.',
      fields,
      raw,
    };
  }

  const smsMatch = trimmed.match(/^(?:SMSTO|sms):([^:?]*)(?:[:?](?:&?body=)?([\s\S]*))?$/i);
  if (smsMatch) {
    const fields: PayloadField[] = [{ label: 'Number', value: smsMatch[1] }];
    if (smsMatch[2]) {
      let message = smsMatch[2];
      try {
        message = decodeURIComponent(message);
      } catch {
        // Keep the literal text if it is not valid percent-encoding.
      }
      fields.push({ label: 'Message', value: message });
    }
    return {
      kind: 'sms',
      label: 'Text message (SMS)',
      summary: 'Scanning opens the messaging app with this text prefilled. Nothing sends until the person taps send.',
      fields,
      raw,
    };
  }

  if (/^tel:/i.test(trimmed)) {
    return {
      kind: 'phone',
      label: 'Phone number',
      summary: 'Scanning offers to call this number.',
      fields: [{ label: 'Number', value: trimmed.slice(4) }],
      raw,
    };
  }

  const geoMatch = trimmed.match(/^geo:(-?[\d.]+),(-?[\d.]+)(?:\?q=([\s\S]*))?$/i);
  if (geoMatch) {
    const fields: PayloadField[] = [
      { label: 'Latitude', value: geoMatch[1] },
      { label: 'Longitude', value: geoMatch[2] },
    ];
    if (geoMatch[3]) {
      let label = geoMatch[3];
      try {
        label = decodeURIComponent(label);
      } catch {
        // Keep literal.
      }
      fields.push({ label: 'Label', value: label });
    }
    return {
      kind: 'geo',
      label: 'Map location',
      summary: 'Scanning opens a maps app at these coordinates.',
      fields,
      raw,
    };
  }

  const url = tryParseUrl(trimmed);
  if (url && /^(https?|ftp):$/.test(url.protocol)) return parseUrl(trimmed, url);
  if (/^www\./i.test(trimmed)) {
    const withScheme = tryParseUrl(`https://${trimmed}`);
    if (withScheme) {
      const parsed = parseUrl(`https://${trimmed}`, withScheme);
      parsed.summary =
        'This is a web address without a scheme. Most scanners treat it as a link and open it over https. The destination is shown defanged and is deliberately not clickable here.';
      parsed.raw = raw;
      return parsed;
    }
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return {
      kind: 'unknown',
      label: 'Unrecognized format',
      summary:
        'This payload uses a scheme or format this tool does not recognize, so it is shown as raw text only. A scanner app might still act on it; treat unknown actions with the same caution as unknown links.',
      fields: [{ label: 'Scheme', value: trimmed.slice(0, trimmed.indexOf(':')) }],
      raw,
    };
  }

  return {
    kind: 'text',
    label: 'Plain text',
    summary: 'Scanning shows this text. It does not open a link or start an action by itself.',
    fields: [],
    raw,
  };
}

/* ------------------------------------------------------------- risk rules */

/**
 * Well-known URL shortener / redirector hosts. This list is partial by
 * nature and will never be complete; it exists to flag the common cases,
 * not to certify that an unlisted host is a final destination.
 */
export const SHORTENER_HOSTS: ReadonlySet<string> = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'shorturl.at',
  'rb.gy',
  'tiny.cc',
  's.id',
  'qr.ae',
  'qrco.de',
  'qrfy.com',
  'flowcode.com',
  'linktr.ee',
]);

/**
 * Small set of heavily impersonated brands, checked only for the crude
 * pattern "brand name appears in the host but the host is not the brand's
 * own domain". Partial by design; absence of a finding means nothing.
 */
const BRAND_DOMAINS: ReadonlyArray<readonly [string, string]> = [
  ['paypal', 'paypal.com'],
  ['apple', 'apple.com'],
  ['microsoft', 'microsoft.com'],
  ['google', 'google.com'],
  ['amazon', 'amazon.com'],
  ['netflix', 'netflix.com'],
  ['facebook', 'facebook.com'],
  ['instagram', 'instagram.com'],
  ['chase', 'chase.com'],
  ['wellsfargo', 'wellsfargo.com'],
  ['bankofamerica', 'bankofamerica.com'],
  ['usps', 'usps.com'],
  ['fedex', 'fedex.com'],
  ['dhl', 'dhl.com'],
];

/** Decode one punycode label (the part after xn--) per RFC 3492. */
export function decodePunycodeLabel(label: string): string | null {
  const input = label.toLowerCase().replace(/^xn--/, '');
  const base = 36;
  const tmin = 1;
  const tmax = 26;
  const skew = 38;
  const damp = 700;
  const initialBias = 72;
  const initialN = 128;
  const adapt = (delta: number, numPoints: number, first: boolean): number => {
    let d = first ? Math.floor(delta / damp) : Math.floor(delta / 2);
    d += Math.floor(d / numPoints);
    let k = 0;
    while (d > ((base - tmin) * tmax) / 2) {
      d = Math.floor(d / (base - tmin));
      k += base;
    }
    return k + Math.floor(((base - tmin + 1) * d) / (d + skew));
  };
  const digitValue = (ch: string): number => {
    const code = ch.charCodeAt(0);
    if (code >= 97 && code <= 122) return code - 97; // a-z -> 0-25
    if (code >= 48 && code <= 57) return code - 48 + 26; // 0-9 -> 26-35
    return -1;
  };

  const output: number[] = [];
  const lastDelim = input.lastIndexOf('-');
  let index = 0;
  if (lastDelim >= 0) {
    for (const ch of input.slice(0, lastDelim)) output.push(ch.charCodeAt(0));
    index = lastDelim + 1;
  }
  let n = initialN;
  let i = 0;
  let bias = initialBias;
  while (index < input.length) {
    const oldI = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (index >= input.length) return null;
      const digit = digitValue(input[index]);
      index += 1;
      if (digit < 0) return null;
      i += digit * w;
      const t = k <= bias ? tmin : k >= bias + tmax ? tmax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const outLen = output.length + 1;
    bias = adapt(i - oldI, outLen, oldI === 0);
    n += Math.floor(i / outLen);
    i %= outLen;
    output.splice(i, 0, n);
    i += 1;
  }
  try {
    return String.fromCodePoint(...output);
  } catch {
    return null;
  }
}

/** Decode any xn-- labels in a hostname for display; null if none. */
export function decodePunycodeHost(hostname: string): string | null {
  if (!hostname.toLowerCase().includes('xn--')) return null;
  const labels = hostname.split('.').map((label) => {
    if (!label.toLowerCase().startsWith('xn--')) return label;
    return decodePunycodeLabel(label) ?? label;
  });
  return labels.join('.');
}

function isIpHost(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[');
}

function assessUrlRisk(url: URL, findings: RiskFinding[]): void {
  const host = url.hostname.toLowerCase();

  if (SHORTENER_HOSTS.has(host)) {
    findings.push({
      severity: 'warning',
      title: 'Shortened or redirected link',
      detail: `${host} is a link shortener or redirect service (checked against a partial list of well-known ones). The code does not contain the final destination, and whoever controls the short link can change where it goes after the code is printed. That is the dynamic-code trade: convenient, but you are trusting the redirector and the account behind it.`,
    });
  }

  const decodedHost = decodePunycodeHost(host);
  if (decodedHost) {
    findings.push({
      severity: 'caution',
      title: 'Internationalized domain (punycode)',
      detail: `The host is encoded as ${host}, which decodes to ${decodedHost}. Punycode is legitimate for non-English domains, but lookalike characters are also a classic impersonation trick. Compare it letter by letter with the address you expected.`,
    });
  }

  if (isIpHost(host)) {
    findings.push({
      severity: 'warning',
      title: 'Raw IP address host',
      detail:
        'The link points at a numeric IP address instead of a named domain. Legitimate services almost never do this in a printed code; it hides who operates the destination.',
    });
  }

  if (url.username || url.password) {
    findings.push({
      severity: 'warning',
      title: 'Credentials embedded in the URL',
      detail:
        'The address contains a username or password before the host. Besides being a credential leak, this pattern is used to disguise the real destination, since everything before the @ is not the host.',
    });
  }

  if (url.protocol === 'http:') {
    findings.push({
      severity: 'caution',
      title: 'Plain http, not https',
      detail:
        'The link is unencrypted. Anything typed on the page it opens can be read or altered in transit, and a login or payment page over http should not be trusted.',
    });
  }

  if (url.port && url.port !== '80' && url.port !== '443') {
    findings.push({
      severity: 'caution',
      title: `Nonstandard port (${url.port})`,
      detail:
        'The link specifies an unusual port. That can be legitimate for self-hosted services, but it is uncommon for public printed codes.',
    });
  }

  for (const [brand, domain] of BRAND_DOMAINS) {
    if (host.includes(brand) && host !== domain && !host.endsWith(`.${domain}`)) {
      findings.push({
        severity: 'warning',
        title: `Mentions "${brand}" but is not ${domain}`,
        detail: `The host contains the name "${brand}" without being ${domain} or a subdomain of it (checked against a small, partial list of commonly impersonated brands). Brand names inside other domains are a standard phishing pattern.`,
      });
      break;
    }
  }

  if (host.split('.').length >= 5) {
    findings.push({
      severity: 'info',
      title: 'Deeply nested subdomain',
      detail:
        'The host has many subdomain levels. Only the last two parts identify the operator; everything before them can say anything, including a trusted-looking name.',
    });
  }
}

function assessPhoneRisk(number: string, findings: RiskFinding[]): void {
  const digits = number.replace(/[^\d+]/g, '');
  if (/^\+?1?900/.test(digits) || /^\+?1?\d{3}976/.test(digits)) {
    findings.push({
      severity: 'caution',
      title: 'Check this number before calling or texting',
      detail:
        'The number pattern resembles a premium-rate range (such as 1-900 in North America), where calls or texts can carry per-minute or per-message charges. This is a pattern match, not a certainty; verify the number through a source you trust.',
    });
  }
}

export function assessRisk(parsed: ParsedPayload): RiskAssessment {
  const findings: RiskFinding[] = [];

  switch (parsed.kind) {
    case 'url': {
      const trimmed = parsed.raw.trim();
      const url = tryParseUrl(/^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed);
      if (url) assessUrlRisk(url, findings);
      break;
    }
    case 'wifi': {
      const security = parsed.fields.find((f) => f.label === 'Security')?.value ?? '';
      if (security.startsWith('Open')) {
        findings.push({
          severity: 'caution',
          title: 'Open WiFi network',
          detail:
            'This code joins an unencrypted network. Traffic on open WiFi can be observed by others nearby; avoid banking or logins on it, or use a VPN.',
        });
      } else if (security === 'WEP') {
        findings.push({
          severity: 'warning',
          title: 'WEP security is broken',
          detail:
            'WEP encryption has been trivially crackable for two decades. Joining is roughly as exposed as an open network, and a code offering WEP in 2026 deserves a second look.',
        });
      }
      findings.push({
        severity: 'info',
        title: 'Confirm the network name matches the venue',
        detail:
          'A lookalike network name is the WiFi version of a sticker-over-the-code attack. Check the SSID against signage or staff before joining.',
      });
      break;
    }
    case 'phone':
    case 'sms': {
      const number = parsed.fields.find((f) => f.label === 'Number')?.value ?? '';
      assessPhoneRisk(number, findings);
      break;
    }
    case 'payment': {
      findings.push({
        severity: 'caution',
        title: 'Payment code: verify merchant and amount in your banking app',
        detail:
          'A sticker swapped over a genuine payment code sends money to whoever printed the sticker, and the merchant name inside the code is whatever the code maker typed. Confirm the recipient and amount on the confirmation screen, not from the printed sign.',
      });
      const checksum = parsed.fields.find((f) => f.label === 'Checksum')?.value ?? '';
      if (checksum.startsWith('Invalid')) {
        findings.push({
          severity: 'warning',
          title: 'Checksum mismatch',
          detail:
            'The payload does not match its own EMVCo checksum, so it was altered, misprinted, or is not a genuine EMVCo payload. Do not pay with it.',
        });
      }
      break;
    }
    case 'contact': {
      findings.push({
        severity: 'info',
        title: 'Contact details are unverified claims',
        detail:
          'Anyone can print a contact code with any name, number, or email. Saving it is low risk; trusting the details for payments or credentials is a separate decision.',
      });
      break;
    }
    case 'unknown': {
      findings.push({
        severity: 'caution',
        title: 'Unrecognized action',
        detail:
          'This tool cannot tell what a scanner app would do with this payload. If you did not expect an unusual format, do not scan it with a general-purpose scanner just to find out.',
      });
      break;
    }
    default:
      break;
  }

  const level: RiskAssessment['level'] = findings.some((f) => f.severity === 'warning')
    ? 'warning'
    : findings.some((f) => f.severity === 'caution')
      ? 'caution'
      : findings.length > 0
        ? 'info'
        : 'none';

  const headline =
    level === 'warning'
      ? 'Warning signs found. Read the findings before acting on this code.'
      : level === 'caution'
        ? 'Some caution is warranted. Read the findings before acting on this code.'
        : level === 'info'
          ? 'No obvious warning signs found, with the notes below.'
          : 'No obvious warning signs found by these checks.';

  return { level, headline, findings };
}

/** The honesty statement shown with every report. */
export const TRUST_DISCLAIMER =
  'QR codes carry no signature and no sender, so no tool can certify one as legitimate from the code alone. This report checks the payload for known warning patterns and shows you exactly what the code contains; the decision to act on it stays yours. When in doubt, reach the business through its official app or a typed address instead of the code.';
