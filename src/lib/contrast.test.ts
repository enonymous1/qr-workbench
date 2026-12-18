import { describe, expect, it } from 'vitest';
import { assessContrast, contrastRatio, parseHexColor, relativeLuminance } from './contrast';

describe('parseHexColor', () => {
  it('parses 6-digit and 3-digit hex', () => {
    expect(parseHexColor('#112233')).toEqual({ r: 17, g: 34, b: 51 });
    expect(parseHexColor('#123')).toEqual({ r: 17, g: 34, b: 51 });
  });

  it('rejects non-hex values', () => {
    expect(parseHexColor('red')).toBeNull();
    expect(parseHexColor('#12345')).toBeNull();
    expect(parseHexColor('112233')).toBeNull();
  });
});

describe('relativeLuminance and contrastRatio', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1);
  });

  it('gives 21:1 for black on white and 1:1 for identical colors', () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    expect(contrastRatio(black, white)).toBeCloseTo(21);
    expect(contrastRatio(white, black)).toBeCloseTo(21);
    expect(contrastRatio(white, white)).toBeCloseTo(1);
  });

  it('matches the known ratio for #767676 on white (about 4.54:1)', () => {
    const gray = parseHexColor('#767676');
    const white = parseHexColor('#ffffff');
    expect(gray && white && contrastRatio(gray, white)).toBeCloseTo(4.54, 1);
  });
});

describe('assessContrast', () => {
  it('passes black on white', () => {
    const report = assessContrast('#000000', '#ffffff');
    expect(report.verdict).toBe('good');
    expect(report.blocksDownload).toBe(false);
  });

  it('warns in the 3.0 to 4.5 band without blocking', () => {
    // #8a8a8a on white is about 3.45:1.
    const report = assessContrast('#8a8a8a', '#ffffff');
    expect(report.verdict).toBe('warning');
    expect(report.blocksDownload).toBe(false);
  });

  it('blocks below 3.0:1', () => {
    const report = assessContrast('#bbbbbb', '#ffffff');
    expect(report.verdict).toBe('blocked');
    expect(report.blocksDownload).toBe(true);
  });

  it('blocks inverted light-on-dark even at full contrast', () => {
    const report = assessContrast('#ffffff', '#000000');
    expect(report.verdict).toBe('inverted');
    expect(report.blocksDownload).toBe(true);
    expect(report.ratio).toBeCloseTo(21);
  });

  it('blocks unparseable colors', () => {
    const report = assessContrast('banana', '#ffffff');
    expect(report.blocksDownload).toBe(true);
  });
});
