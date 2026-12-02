/** Tells semaphore handles apart from mutexes, and holds the user's manual marks. */
import { evaluateConstant } from './macros';
import { IgnoreStore } from './mutexIgnore';
import type { MutexCall } from './mutexTracker';
import type { PrimitiveInfo, PrimitiveKind } from './primitives';
import { isInterruptFunction } from './rtosApi';

const CREATED_ROLE: Partial<Record<PrimitiveKind, string>> = {
  'Binary Semaphore': 'Binary',
  'Counting Semaphore': 'Counting',
};

/**
 * Sets `role` on every call whose handle was created as a binary or counting semaphore, or
 * is used from an interrupt: with a `FromISR` call, or in an `_IRQHandler`, `_ISR` or HAL
 * callback function. Calls without a role are mutex calls.
 *
 * A CMSIS semaphore that starts available (`osSemaphoreNew(1, 1, ...)`) and is only ever taken
 * and given in pairs within one function behaves as a lock, so it stays with the mutexes.
 */
export function classifySemaphores(
  calls: readonly MutexCall[],
  primitives: readonly PrimitiveInfo[],
): MutexCall[] {
  const created = new Map<string, string>();
  const startsAvailable = new Set<string>();
  for (const { handleVar, kind, createdBy, itemSize } of primitives) {
    const role = CREATED_ROLE[kind];
    if (role) {
      created.set(handleVar, role);
      if (createdBy === 'osSemaphoreNew' && kind === 'Binary Semaphore') {
        if (evaluateConstant(itemSize) === 1) {
          startsAvailable.add(handleVar);
        }
      }
    }
  }
  const fromInterrupt = new Set(
    calls
      .filter((call) => call.operation.endsWith('FromISR') || isInterruptFunction(call.enclosingFunction))
      .map((call) => call.mutexName),
  );

  return calls.map((call) => {
    const handle = call.mutexName;
    if (startsAvailable.has(handle) && !fromInterrupt.has(handle) && isLock(calls, handle)) {
      return call;
    }
    const role = [created.get(handle), fromInterrupt.has(handle) ? 'ISR Signaled' : undefined]
      .filter(Boolean)
      .join(', ');
    return role ? { ...call, role } : call;
  });
}

/** Every call on the handle is paired, and each pair stays inside one function. */
function isLock(calls: readonly MutexCall[], handle: string): boolean {
  const own = calls.filter((call) => call.mutexName === handle);
  const functions = new Map<string, Set<string>>();
  for (const call of own) {
    if (call.pairId === null) {
      return false;
    }
    functions.set(call.pairId, (functions.get(call.pairId) ?? new Set()).add(call.enclosingFunction));
  }
  return own.length > 0 && [...functions.values()].every((names) => names.size === 1);
}

/** Handles marked as semaphores, per document, for this session only. */
export class SemaphoreMarks {
  private readonly store = new IgnoreStore();

  mark(documentId: string, handle: string): void {
    this.store.ignore(documentId, handle);
  }

  unmarkAll(documentId: string): void {
    this.store.restore(documentId);
  }

  handles(documentId: string): string[] {
    return this.store.keys(documentId);
  }
}
