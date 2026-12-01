/** Lists semaphore/mutex take and give calls and pairs them per handle, in source order. */
import { findCalls } from './calls';
import { maskSource } from './source';

export type MutexStatus = 'Taken' | 'Freed';

export interface MutexCall {
  /** Sequential call index, from 0, in source order. */
  id: number;
  /** First argument as written, without whitespace, so `dev->lock` stays distinct. */
  mutexName: string;
  /** 1-indexed line of this call. */
  line: number;
  status: MutexStatus;
  /** Shared by a take and the give that releases it. */
  pairId: string | null;
  unmatched: boolean;
}

const STATUS_BY_API: Record<string, MutexStatus> = {
  xSemaphoreTake: 'Taken',
  xSemaphoreTakeRecursive: 'Taken',
  xSemaphoreTakeFromISR: 'Taken',
  xSemaphoreGive: 'Freed',
  xSemaphoreGiveRecursive: 'Freed',
  xSemaphoreGiveFromISR: 'Freed',
};

export function trackMutexCalls(source: string): MutexCall[] {
  const calls: MutexCall[] = findCalls(maskSource(source), Object.keys(STATUS_BY_API))
    .map((call) => ({
      mutexName: (call.args[0] ?? '').replace(/\s+/g, ''),
      line: call.line,
      status: STATUS_BY_API[call.name],
    }))
    .filter((call) => call.mutexName !== '')
    .map((call, id) => ({ id, ...call, pairId: null, unmatched: true }));
  pairCalls(calls);
  return calls;
}

/**
 * A give releases the latest open take of the same handle, so nested recursive takes pair
 * inside out. Pairs are numbered by the order of their takes.
 */
function pairCalls(calls: MutexCall[]): void {
  const open = new Map<string, MutexCall[]>();
  const pairs: [MutexCall, MutexCall][] = [];

  for (const call of calls) {
    const takes = open.get(call.mutexName) ?? [];
    open.set(call.mutexName, takes);
    if (call.status === 'Taken') {
      takes.push(call);
    } else {
      const take = takes.pop();
      if (take) {
        pairs.push([take, call]);
      }
    }
  }

  pairs.sort(([a], [b]) => a.id - b.id);
  pairs.forEach((pair, index) => {
    for (const call of pair) {
      call.pairId = `pair-${index + 1}`;
      call.unmatched = false;
    }
  });
}
