/** Tells semaphore handles apart from mutexes, and holds the user's manual marks. */
import { IgnoreStore } from './mutexIgnore';
import type { MutexCall } from './mutexTracker';
import type { PrimitiveInfo, PrimitiveKind } from './primitives';

const CREATED_ROLE: Partial<Record<PrimitiveKind, string>> = {
  'Binary Semaphore': 'Binary',
  'Counting Semaphore': 'Counting',
};

/**
 * Sets `role` on every call whose handle was created as a binary or counting semaphore, or
 * is used with a `FromISR` call anywhere in the file. Calls without a role are mutex calls.
 */
export function classifySemaphores(
  calls: readonly MutexCall[],
  primitives: readonly PrimitiveInfo[],
): MutexCall[] {
  const created = new Map<string, string>();
  for (const { handleVar, kind } of primitives) {
    const role = CREATED_ROLE[kind];
    if (role) {
      created.set(handleVar, role);
    }
  }
  const fromIsr = new Set(
    calls.filter((call) => call.operation.endsWith('FromISR')).map((call) => call.mutexName),
  );

  return calls.map((call) => {
    const isr = fromIsr.has(call.mutexName) ? 'ISR Signaled' : undefined;
    const role = [created.get(call.mutexName), isr].filter(Boolean).join(', ');
    return role ? { ...call, role } : call;
  });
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
