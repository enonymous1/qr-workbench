import { describe, expect, it } from 'vitest';
import {
  MAX_BYTE_CAPACITY,
  capacityReport,
  moduleCountForVersion,
  payloadByteLength,
} from './capacity';

describe('MAX_BYTE_CAPACITY', () => {
  it('matches the version 40 byte-mode maximums', () => {
    expect(MAX_BYTE_CAPACITY).toEqual({ L: 2953, M: 2331, Q: 1663, H: 1273 });
  });

  it('decreases as error correction increases', () => {
    expect(MAX_BYTE_CAPACITY.L).toBeGreaterThan(MAX_BYTE_CAPACITY.M);
    expect(MAX_BYTE_CAPACITY.M).toBeGreaterThan(MAX_BYTE_CAPACITY.Q);
    expect(MAX_BYTE_CAPACITY.Q).toBeGreaterThan(MAX_BYTE_CAPACITY.H);
  });
});

describe('payloadByteLength', () => {
  it('counts UTF-8 bytes, not characters', () => {
    expect(payloadByteLength('abc')).toBe(3);
    expect(payloadByteLength('caf\u00e9')).toBe(5);
    expect(payloadByteLength('\u{1f600}')).toBe(4);
  });
});

describe('capacityReport', () => {
  it('reports bytes, max, and fraction', () => {
    const report = capacityReport('x'.repeat(100), 'M');
    expect(report.bytes).toBe(100);
    expect(report.maxBytes).toBe(2331);
    expect(report.fraction).toBeCloseTo(100 / 2331);
    expect(report.fits).toBe(true);
  });

  it('flags payloads over capacity instead of truncating', () => {
    const report = capacityReport('x'.repeat(1274), 'H');
    expect(report.fits).toBe(false);
    expect(report.fraction).toBeGreaterThan(1);
  });

  it('fits exactly at the limit', () => {
    expect(capacityReport('x'.repeat(2953), 'L').fits).toBe(true);
    expect(capacityReport('x'.repeat(2954), 'L').fits).toBe(false);
  });
});

describe('moduleCountForVersion', () => {
  it('is 21 at version 1 and 177 at version 40', () => {
    expect(moduleCountForVersion(1)).toBe(21);
    expect(moduleCountForVersion(40)).toBe(177);
  });
});
