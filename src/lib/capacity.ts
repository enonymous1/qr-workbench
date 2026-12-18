/**
 * QR capacity facts. Byte-mode capacities are the version 40 maximums from
 * the QR specification (ISO/IEC 18004): the most payload bytes a single code
 * can hold at each error-correction level.
 */

export type EccLevel = 'L' | 'M' | 'Q' | 'H';

export const ECC_LEVELS: readonly EccLevel[] = ['L', 'M', 'Q', 'H'];

export const MAX_BYTE_CAPACITY: Record<EccLevel, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273,
};

/** Plain-language guidance shown next to the level picker. */
export const ECC_GUIDANCE: Record<EccLevel, string> = {
  L: 'Low, about 7% damage recovery. Smallest, least dense code. Fine for screens.',
  M: 'Medium, about 15% damage recovery. A good default for print and screens.',
  Q: 'Quartile, about 25% damage recovery. Better for labels that may get scuffed.',
  H: 'High, about 30% damage recovery. Most resilient, but the densest code.',
};

/** UTF-8 byte length, which is what QR byte-mode capacity is measured in. */
export function payloadByteLength(payload: string): number {
  return new TextEncoder().encode(payload).length;
}

export interface CapacityReport {
  bytes: number;
  maxBytes: number;
  /** 0 to 1; above 1 means the payload cannot fit at this level. */
  fraction: number;
  fits: boolean;
}

export function capacityReport(payload: string, level: EccLevel): CapacityReport {
  const bytes = payloadByteLength(payload);
  const maxBytes = MAX_BYTE_CAPACITY[level];
  return { bytes, maxBytes, fraction: maxBytes === 0 ? 0 : bytes / maxBytes, fits: bytes <= maxBytes };
}

/** Modules per side for a QR version: 21 at version 1, +4 per version. */
export function moduleCountForVersion(version: number): number {
  return 17 + version * 4;
}
