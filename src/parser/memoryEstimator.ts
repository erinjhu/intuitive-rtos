/** Static RAM estimate: task stacks plus queue buffers, compared with `configTOTAL_HEAP_SIZE`. */
import { evaluateConstant, type MacroTable } from './macros';
import type { QueueRing } from './queueRings';
import { STACK_WORD_BYTES, type TaskInfo } from './tasks';
import { sizeOfType, type Declarations } from './typeSizes';

export interface Resolution {
  resolved: number;
  /** Counted as zero bytes in the total. */
  unresolved: number;
}

export interface MemoryEstimate {
  /** `sizeof(StackType_t)`. */
  stackTypeBytes: number;
  /** True when `portSTACK_TYPE` was not found and the 32-bit default was used. */
  stackTypeAssumed: boolean;
  taskStackBytes: number;
  queueStorageBytes: number;
  /** `taskStackBytes + queueStorageBytes`. Kernel overhead is not included. */
  totalEstimatedBytes: number;
  tasks: Resolution;
  queues: Resolution;
  /** Null when no `FreeRTOSConfig.h` with a resolvable `configTOTAL_HEAP_SIZE` was found. */
  configTotalHeapSize: number | null;
  /** Negative when over budget. Null without a heap size. */
  remainingBytes: number | null;
  /** One decimal place; may exceed 100. */
  percentUsed: number | null;
  overBudget: boolean;
}

export const DEFAULT_STACK_TYPE_BYTES = 4;
export const HEAP_NOT_DETECTED = 'FreeRTOSConfig.h / configTOTAL_HEAP_SIZE not detected';

/** `configTOTAL_HEAP_SIZE` such as `((size_t)(32 * 1024))`, or null if absent or unresolvable. */
export function parseHeapSize(macros: MacroTable): number | null {
  if (!macros.has('configTOTAL_HEAP_SIZE')) {
    return null;
  }
  const value = evaluateConstant('configTOTAL_HEAP_SIZE', macros);
  return value !== null && value > 0 ? value : null;
}

function resolveStackType(declarations: Declarations): Pick<MemoryEstimate, 'stackTypeBytes' | 'stackTypeAssumed'> {
  const type = declarations.macros.get('portSTACK_TYPE');
  const size = type === undefined ? null : sizeOfType(type, declarations);
  return size
    ? { stackTypeBytes: size.bytes, stackTypeAssumed: false }
    : { stackTypeBytes: DEFAULT_STACK_TYPE_BYTES, stackTypeAssumed: true };
}

/** FreeRTOS stacks are counted in words of `StackType_t`; CMSIS `stack_size` is already bytes. */
function stackBytesOf(task: TaskInfo, stackTypeBytes: number): number | null {
  if (task.stackBytes === null) {
    return null;
  }
  return task.stackUnit === 'bytes'
    ? task.stackBytes
    : (task.stackBytes / STACK_WORD_BYTES) * stackTypeBytes;
}

export function estimateMemory(
  tasks: readonly TaskInfo[],
  queues: readonly QueueRing[],
  declarations: Declarations,
): MemoryEstimate {
  const stackType = resolveStackType(declarations);
  const stacks = tasks.map((task) => stackBytesOf(task, stackType.stackTypeBytes));
  const buffers = queues.map((queue) =>
    queue.capacity === null || queue.resolvedBytes === null ? null : queue.capacity * queue.resolvedBytes,
  );
  const sum = (values: readonly (number | null)[]): number =>
    values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const count = (values: readonly (number | null)[]): Resolution => {
    const resolved = values.filter((value) => value !== null).length;
    return { resolved, unresolved: values.length - resolved };
  };

  const taskStackBytes = sum(stacks);
  const queueStorageBytes = sum(buffers);
  const totalEstimatedBytes = taskStackBytes + queueStorageBytes;
  const configTotalHeapSize = parseHeapSize(declarations.macros);

  return {
    ...stackType,
    taskStackBytes,
    queueStorageBytes,
    totalEstimatedBytes,
    tasks: count(stacks),
    queues: count(buffers),
    configTotalHeapSize,
    remainingBytes: configTotalHeapSize === null ? null : configTotalHeapSize - totalEstimatedBytes,
    percentUsed:
      configTotalHeapSize === null
        ? null
        : Math.round((totalEstimatedBytes / configTotalHeapSize) * 1000) / 10,
    overBudget: configTotalHeapSize !== null && totalEstimatedBytes > configTotalHeapSize,
  };
}
