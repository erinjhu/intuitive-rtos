/**
 * CubeMX regenerates a file and keeps only the code between `USER CODE BEGIN` and
 * `USER CODE END` markers, so an inserted line must land inside one of those regions.
 */
import { lineStart } from './blocks';

export interface UserRegion {
  /** Start of the line after the BEGIN marker. */
  from: number;
  /** Start of the END marker line. A line inserted here goes just above the marker. */
  to: number;
}

/** Empty for files without markers, where every position is allowed. */
export function findUserRegions(source: string): UserRegion[] {
  const regions: UserRegion[] = [];
  let from: number | null = null;
  let offset = 0;
  for (const line of source.split('\n')) {
    if (/\/\*\s*USER CODE BEGIN\b/.test(line)) {
      from = offset + line.length + 1;
    } else if (from !== null && /\/\*\s*USER CODE END\b/.test(line)) {
      regions.push({ from, to: offset });
      from = null;
    }
    offset += line.length + 1;
  }
  return regions;
}

/**
 * The offset at which to insert instead of `offset`, or null if no allowed spot exists. The
 * start and end of a function body sit outside its user regions, so they move to the nearest
 * region edge when nothing but whitespace separates the two. `code` has comments blanked.
 */
export function placeInUserCode(
  regions: readonly UserRegion[],
  code: string,
  offset: number,
  fn: { open: number; close: number },
  edge?: 'start' | 'end',
): number | null {
  if (regions.length === 0) {
    return offset;
  }
  const line = lineStart(code, offset);
  if (regions.some((region) => region.from <= line && line <= region.to)) {
    return offset;
  }
  if (edge === 'start') {
    const region = regions.find(
      (candidate) =>
        candidate.from > fn.open &&
        candidate.from < fn.close &&
        code.slice(fn.open + 1, lineStart(code, candidate.from - 1)).trim() === '',
    );
    return region ? region.from : null;
  }
  if (edge === 'end') {
    const region = [...regions].reverse().find((candidate) => {
      const markerEnd = code.indexOf('\n', candidate.to);
      return (
        candidate.to > fn.open &&
        candidate.to < fn.close &&
        code.slice(markerEnd === -1 ? fn.close : markerEnd, fn.close).trim() === ''
      );
    });
    return region ? region.to : null;
  }
  return null;
}
