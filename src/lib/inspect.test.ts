import { describe, expect, it } from 'vitest';
import {
  assessRisk,
  crc16Ccitt,
  decodePunycodeHost,
  defangUrl,
  parseEmvTlv,
  parsePayload,
  unescapeWifiValue,
} from './inspect';
import { buildWifiPayload } from './payloads';

describe('WiFi inspection', () => {
  it('round-trips the generator builder, including escaped characters', () => {
    const payload = buildWifiPayload({
      ssid: 'Cafe; "Guest", 5G',
      password: 'p@ss\\word:1',
      security: 'WPA',
      hidden: true,
    });
    const parsed = parsePayload(payload);
    expect(parsed.kind).toBe('wifi');
    expect(parsed.fields).toContainEqual({ label: 'Network name (SSID)', value: 'Cafe; "Guest", 5G' });
    expect(parsed.fields).toContainEqual({ label: 'Password', value: 'p@ss\\word:1', sensitive: true });
    expect(parsed.fields).toContainEqual({ label: 'Hidden network', value: 'Yes' });
  });

  it('flags open and WEP networks', () => {
    const open = assessRisk(parsePayload('WIFI:T:nopass;S:FreeWiFi;;'));
    expect(open.level).toBe('caution');
    expect(open.findings[0].title).toMatch(/Open WiFi/);
    const wep = assessRisk(parsePayload('WIFI:T:WEP;S:Old;P:abcde;;'));
    expect(wep.level).toBe('warning');
  });

  it('unescapes WiFi values', () => {
    expect(unescapeWifiValue('a\\;b\\\\c')).toBe('a;b\\c');
  });
});

describe('contact inspection', () => {
  it('parses vCard fields', () => {
    const parsed = parsePayload(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nORG:Analytical Engines\r\nTEL:+1-555-010-2030\r\nEMAIL:ada@example.com\r\nEND:VCARD',
    );
    expect(parsed.kind).toBe('contact');
    expect(parsed.fields).toContainEqual({ label: 'Name', value: 'Ada Lovelace' });
    expect(parsed.fields).toContainEqual({ label: 'Email', value: 'ada@example.com' });
    expect(parsed.fields).toContainEqual({ label: 'vCard version', value: '3.0' });
  });

  it('parses MECARD fields', () => {
    const parsed = parsePayload('MECARD:N:Doe,John;TEL:+15550102030;EMAIL:john@example.com;;');
    expect(parsed.kind).toBe('contact');
    expect(parsed.label).toMatch(/MECARD/);
    expect(parsed.fields).toContainEqual({ label: 'Name', value: 'Doe John' });
    expect(parsed.fields).toContainEqual({ label: 'Phone', value: '+15550102030' });
  });
});

describe('action payloads', () => {
  it('parses mailto with subject and body', () => {
    const parsed = parsePayload('mailto:hello@example.com?subject=Hi%20there&body=Line%20one');
    expect(parsed.kind).toBe('email');
    expect(parsed.fields).toContainEqual({ label: 'To', value: 'hello@example.com' });
    expect(parsed.fields).toContainEqual({ label: 'Subject', value: 'Hi there' });
  });

  it('parses SMSTO and sms forms', () => {
    expect(parsePayload('SMSTO:+15550102030:Book a table').kind).toBe('sms');
    const parsed = parsePayload('sms:+15550102030?&body=Hello%20there');
    expect(parsed.fields).toContainEqual({ label: 'Message', value: 'Hello there' });
  });

  it('parses tel and geo', () => {
    expect(parsePayload('tel:+1-555-010-2030').kind).toBe('phone');
    const geo = parsePayload('geo:38.3032,-77.4605?q=Example%20Park');
    expect(geo.kind).toBe('geo');
    expect(geo.fields).toContainEqual({ label: 'Label', value: 'Example Park' });
  });

  it('parses a calendar event', () => {
    const parsed = parsePayload(
      'BEGIN:VEVENT\r\nSUMMARY:Team lunch\r\nDTSTART:20261220T170000Z\r\nDTEND:20261220T180000Z\r\nLOCATION:Example Cafe\r\nEND:VEVENT',
    );
    expect(parsed.kind).toBe('calendar');
    expect(parsed.fields).toContainEqual({ label: 'Event', value: 'Team lunch' });
    expect(parsed.fields).toContainEqual({ label: 'Starts', value: '2026-12-20 17:00 UTC' });
  });

  it('labels unknown schemes and plain text honestly', () => {
    expect(parsePayload('bitcoin:bc1qexample').kind).toBe('unknown');
    expect(parsePayload('Table 12, two guests').kind).toBe('text');
  });
});

describe('payment payloads', () => {
  // Minimal EMVCo-style payload built with the same CRC the parser checks.
  function emvPayload(): string {
    const body =
      '000201' + '010211' + '52045411' + '5303840' + '540510.00' + '5802US' +
      '5913EXAMPLE STORE' + '6007ANYTOWN' + '6304';
    return body + crc16Ccitt(body);
  }

  it('detects EMVCo TLV and parses standard fields', () => {
    const payload = emvPayload();
    expect(parseEmvTlv(payload)).not.toBeNull();
    const parsed = parsePayload(payload);
    expect(parsed.kind).toBe('payment');
    expect(parsed.fields).toContainEqual({ label: 'Merchant name (as encoded)', value: 'EXAMPLE STORE' });
    expect(parsed.fields).toContainEqual({ label: 'Amount (as encoded)', value: '10.00' });
    expect(parsed.fields.find((f) => f.label === 'Checksum')?.value).toMatch(/^Valid/);
  });

  it('flags a tampered checksum as a warning', () => {
    const payload = emvPayload().replace('EXAMPLE STORE', 'EXAMPLE STORF');
    const risk = assessRisk(parsePayload(payload));
    expect(risk.level).toBe('warning');
    expect(risk.findings.some((f) => f.title === 'Checksum mismatch')).toBe(true);
  });

  it('does not misclassify ordinary digit strings', () => {
    expect(parsePayload('000201123456').kind).not.toBe('payment');
  });
});

describe('URL risk rules', () => {
  it('defangs URLs', () => {
    expect(defangUrl('https://bit.ly/abc')).toBe('hxxps://bit[.]ly/abc');
    expect(defangUrl('http://user:pass@evil.example.com:8080/x')).toBe(
      'hxxp://user:***@evil[.]example[.]com:8080/x',
    );
  });

  it('flags shorteners as dynamic redirect risk', () => {
    const risk = assessRisk(parsePayload('https://bit.ly/example-menu'));
    expect(risk.level).toBe('warning');
    expect(risk.findings[0].title).toMatch(/Shortened/);
  });

  it('decodes punycode hosts', () => {
    expect(decodePunycodeHost('xn--mnchen-3ya.de')).toBe('münchen.de');
    expect(decodePunycodeHost('example.com')).toBeNull();
    const risk = assessRisk(parsePayload('https://xn--mnchen-3ya.de/'));
    expect(risk.findings.some((f) => f.title.includes('punycode'))).toBe(true);
  });

  it('flags IP hosts, embedded credentials, http, and odd ports', () => {
    const risk = assessRisk(parsePayload('http://user:pass@192.0.2.10:8080/login'));
    const titles = risk.findings.map((f) => f.title).join(' | ');
    expect(titles).toMatch(/IP address/);
    expect(titles).toMatch(/Credentials/);
    expect(titles).toMatch(/Plain http/);
    expect(titles).toMatch(/Nonstandard port/);
    expect(risk.level).toBe('warning');
  });

  it('flags brand names on foreign domains, not the real domain', () => {
    expect(assessRisk(parsePayload('https://paypal-secure.example.com/')).level).toBe('warning');
    expect(assessRisk(parsePayload('https://www.paypal.com/signin')).level).toBe('none');
  });

  it('never calls a clean link safe', () => {
    const risk = assessRisk(parsePayload('https://example.com/menu'));
    expect(risk.level).toBe('none');
    expect(risk.headline).toMatch(/No obvious warning signs/);
    expect(risk.headline.toLowerCase()).not.toContain('safe');
  });
});

describe('phone risk', () => {
  it('cautions on premium-rate patterns without stating fact', () => {
    const risk = assessRisk(parsePayload('tel:+1-900-555-0100'));
    expect(risk.level).toBe('caution');
    expect(risk.findings[0].detail).toMatch(/not a certainty/);
  });

  it('leaves ordinary numbers alone', () => {
    expect(assessRisk(parsePayload('tel:+1-555-010-2030')).level).toBe('none');
  });
});
