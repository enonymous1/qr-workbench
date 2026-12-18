import { describe, expect, it } from 'vitest';
import {
  buildEmailPayload,
  buildGeoPayload,
  buildPhonePayload,
  buildSmsPayload,
  buildUrlPayload,
  buildWifiPayload,
  escapeWifiValue,
  normalizePhoneNumber,
  suggestFilename,
} from './payloads';

describe('buildUrlPayload', () => {
  it('passes URLs through untouched', () => {
    expect(buildUrlPayload({ text: 'https://example.com/a?b=c&d=e' })).toBe(
      'https://example.com/a?b=c&d=e',
    );
  });

  it('passes plain text through and trims edge whitespace only', () => {
    expect(buildUrlPayload({ text: '  hello world  ' })).toBe('hello world');
  });
});

describe('escapeWifiValue', () => {
  it('escapes backslash, semicolon, comma, colon, and quote', () => {
    expect(escapeWifiValue('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f');
  });

  it('escapes backslash first so escapes are not double-escaped', () => {
    expect(escapeWifiValue('\\;')).toBe('\\\\\\;');
  });

  it('leaves ordinary characters alone', () => {
    expect(escapeWifiValue('HomeNet-5G_2.4')).toBe('HomeNet-5G_2.4');
  });
});

describe('buildWifiPayload', () => {
  it('builds a WPA payload', () => {
    expect(
      buildWifiPayload({ ssid: 'HomeNet', password: 'hunter2', security: 'WPA', hidden: false }),
    ).toBe('WIFI:T:WPA;S:HomeNet;P:hunter2;;');
  });

  it('escapes special characters in SSID and password', () => {
    expect(
      buildWifiPayload({
        ssid: 'Cafe;Guest:5G',
        password: 'p@ss\\word"1,2',
        security: 'WPA',
        hidden: false,
      }),
    ).toBe('WIFI:T:WPA;S:Cafe\\;Guest\\:5G;P:p@ss\\\\word\\"1\\,2;;');
  });

  it('omits the password field for open networks', () => {
    expect(
      buildWifiPayload({ ssid: 'OpenNet', password: 'ignored', security: 'nopass', hidden: false }),
    ).toBe('WIFI:T:nopass;S:OpenNet;;');
  });

  it('adds the hidden flag only when hidden', () => {
    expect(
      buildWifiPayload({ ssid: 'Secret', password: 'pw', security: 'WEP', hidden: true }),
    ).toBe('WIFI:T:WEP;S:Secret;P:pw;H:true;;');
  });

  it('keeps an empty password field for secured networks so the format stays explicit', () => {
    expect(buildWifiPayload({ ssid: 'Net', password: '', security: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:Net;P:;;',
    );
  });
});

describe('buildEmailPayload', () => {
  it('builds a bare mailto when subject and body are empty', () => {
    expect(buildEmailPayload({ address: 'ada@example.com', subject: '', body: '' })).toBe(
      'mailto:ada@example.com',
    );
  });

  it('percent-encodes subject and body', () => {
    expect(
      buildEmailPayload({
        address: 'ada@example.com',
        subject: 'Hello there',
        body: 'Line one\nLine two & more',
      }),
    ).toBe('mailto:ada@example.com?subject=Hello%20there&body=Line%20one%0ALine%20two%20%26%20more');
  });

  it('omits only the empty field', () => {
    expect(buildEmailPayload({ address: 'ada@example.com', subject: '', body: 'Hi' })).toBe(
      'mailto:ada@example.com?body=Hi',
    );
  });
});

describe('normalizePhoneNumber', () => {
  it('keeps a leading plus and strips spaces, parens, dashes, dots', () => {
    expect(normalizePhoneNumber('+1 (555) 010-2030')).toBe('+15550102030');
    expect(normalizePhoneNumber('555.010.2030')).toBe('5550102030');
  });

  it('drops stray plus signs that are not leading', () => {
    expect(normalizePhoneNumber('555+010')).toBe('555010');
  });
});

describe('buildSmsPayload and buildPhonePayload', () => {
  it('builds SMSTO with message', () => {
    expect(buildSmsPayload({ number: '+1 (555) 010-2030', message: 'On my way' })).toBe(
      'SMSTO:+15550102030:On my way',
    );
  });

  it('omits the message separator when empty', () => {
    expect(buildSmsPayload({ number: '5550102030', message: '  ' })).toBe('SMSTO:5550102030');
  });

  it('builds tel: with a normalized number', () => {
    expect(buildPhonePayload({ number: '+44 20 7946 0958' })).toBe('tel:+442079460958');
  });
});

describe('buildGeoPayload', () => {
  it('builds geo:lat,lon without a label', () => {
    expect(buildGeoPayload({ latitude: '38.3032', longitude: '-77.4605', label: '' })).toBe(
      'geo:38.3032,-77.4605',
    );
  });

  it('appends an encoded label query', () => {
    expect(
      buildGeoPayload({ latitude: '38.3032', longitude: '-77.4605', label: 'Riverfront Park' }),
    ).toBe('geo:38.3032,-77.4605?q=Riverfront%20Park');
  });
});

describe('suggestFilename', () => {
  it('slugifies the detail', () => {
    expect(suggestFilename('wifi', 'Cafe Guest 5G!', 'png')).toBe('qr-wifi-cafe-guest-5g.png');
  });

  it('falls back to the type when the detail slugifies to nothing', () => {
    expect(suggestFilename('url', '!!!', 'svg')).toBe('qr-url-url.svg');
  });
});
