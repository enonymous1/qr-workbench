/**
 * Foreground/background contrast checks for scannability.
 *
 * QR scanners binarize the image, so what matters is a strong luminance gap
 * with dark modules on a light background. We compute the WCAG contrast
 * ratio as a familiar, testable proxy and grade it conservatively:
 *   ratio >= 4.5  good
 *   3.0 to 4.5    warning (may scan poorly in bad light or small print)
 *   below 3.0     blocked (download disabled)
 * Inverted codes (light modules on a dark background) are blocked outright:
 * the QR specification assumes dark on light and many phone scanners refuse
 * inverted codes even at high contrast.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Parse `#rgb` or `#rrggbb`; returns null for anything else. */
export function parseHexColor(value: string): Rgb | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio, 1 (identical) to 21 (black on white). Order-free. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export type ContrastVerdict = 'good' | 'warning' | 'blocked' | 'inverted';

export interface ContrastReport {
  ratio: number;
  verdict: ContrastVerdict;
  /** True when downloads must be disabled. */
  blocksDownload: boolean;
  message: string;
}

export const CONTRAST_WARN_BELOW = 4.5;
export const CONTRAST_BLOCK_BELOW = 3.0;

export function assessContrast(foregroundHex: string, backgroundHex: string): ContrastReport {
  const fg = parseHexColor(foregroundHex);
  const bg = parseHexColor(backgroundHex);
  if (!fg || !bg) {
    return {
      ratio: 0,
      verdict: 'blocked',
      blocksDownload: true,
      message: 'Colors must be hex values like #111111.',
    };
  }
  const ratio = contrastRatio(fg, bg);
  const inverted = relativeLuminance(fg) > relativeLuminance(bg);
  if (inverted) {
    return {
      ratio,
      verdict: 'inverted',
      blocksDownload: true,
      message:
        'Inverted code: light modules on a dark background. Many phone scanners refuse these, so downloads are blocked. Swap the colors for a code that scans everywhere.',
    };
  }
  if (ratio < CONTRAST_BLOCK_BELOW) {
    return {
      ratio,
      verdict: 'blocked',
      blocksDownload: true,
      message: `Contrast ${ratio.toFixed(2)}:1 is too low to scan reliably. Downloads are blocked until the colors are further apart.`,
    };
  }
  if (ratio < CONTRAST_WARN_BELOW) {
    return {
      ratio,
      verdict: 'warning',
      blocksDownload: false,
      message: `Contrast ${ratio.toFixed(2)}:1 may scan poorly in bad light or at small print sizes. 4.5:1 or higher is safer.`,
    };
  }
  return {
    ratio,
    verdict: 'good',
    blocksDownload: false,
    message: `Contrast ${ratio.toFixed(2)}:1, comfortably scannable.`,
  };
}
