/** Slice counts and relative radii for drawing queues as ring buffers. */
import { evaluateConstant } from './macros';
import type { PrimitiveInfo } from './primitives';
import { sizeOfType, type Declarations } from './typeSizes';

/** `estimate` involves a struct, union or enum; `unknown` could not be resolved. */
export type SizeSource = 'exact' | 'estimate' | 'unknown';

export interface ItemSize {
  resolvedBytes: number | null;
  sizeSource: SizeSource;
}

export interface QueueRing extends ItemSize {
  line: number;
  handleVar: string;
  /** Raw `uxQueueLength` and `uxItemSize` expressions. */
  length: string;
  itemSize: string;
  used: boolean;
  /** Resolved slot count, or null. */
  capacity: number | null;
  /** Number of slices to draw. */
  slices: number;
  radius: number;
}

export const DEFAULT_SLICES = 6;
/** More slices than this are too thin to tell apart. */
export const MAX_SLICES = 32;
/** Used only to pick a radius for queues of unknown item size. */
export const UNKNOWN_BYTES = 16;
export const MIN_RADIUS = 28;
export const MAX_RADIUS = 54;

const NOTHING: Declarations = { types: new Map(), macros: new Map() };

export function resolveCapacity(length: string, declarations = NOTHING): number | null {
  const value = evaluateConstant(
    length,
    declarations.macros,
    (operand) => sizeOfType(operand, declarations)?.bytes ?? null,
  );
  return value !== null && value > 0 ? value : null;
}

export function sliceCount(capacity: number | null): number {
  return Math.min(capacity ?? DEFAULT_SLICES, MAX_SLICES);
}

export function resolveItemSize(itemSize: string, declarations = NOTHING): ItemSize {
  let sizeSource: SizeSource = 'exact';
  const bytes = evaluateConstant(itemSize, declarations.macros, (operand) => {
    const size = sizeOfType(operand, declarations);
    if (size?.estimated) {
      sizeSource = 'estimate';
    }
    return size?.bytes ?? null;
  });
  return bytes !== null && bytes > 0
    ? { resolvedBytes: bytes, sizeSource }
    : { resolvedBytes: null, sizeSource: 'unknown' };
}

/**
 * Logarithmic between the smallest and largest item, so 1, 4 and 16 bytes are evenly spaced
 * and one huge item does not flatten the rest. Equal sizes get the middle radius.
 */
export function scaleRadius(bytes: number, smallest: number, largest: number): number {
  if (largest <= smallest) {
    return (MIN_RADIUS + MAX_RADIUS) / 2;
  }
  const position = Math.log(bytes / smallest) / Math.log(largest / smallest);
  return Math.round((MIN_RADIUS + position * (MAX_RADIUS - MIN_RADIUS)) * 10) / 10;
}

export function buildQueueRings(
  primitives: readonly PrimitiveInfo[],
  declarations: Declarations,
): QueueRing[] {
  const queues = primitives
    .filter((item) => item.kind === 'Queue')
    .map((item) => ({ item, size: resolveItemSize(item.itemSize, declarations) }));
  const weights = queues.map((queue) => queue.size.resolvedBytes ?? UNKNOWN_BYTES);
  const smallest = Math.min(...weights);
  const largest = Math.max(...weights);

  return queues.map(({ item, size }, index) => {
    const capacity = resolveCapacity(item.length, declarations);
    return {
      line: item.line,
      handleVar: item.handleVar,
      length: item.length,
      itemSize: item.itemSize,
      used: item.used,
      capacity,
      slices: sliceCount(capacity),
      ...size,
      radius: scaleRadius(weights[index], smallest, largest),
    };
  });
}
