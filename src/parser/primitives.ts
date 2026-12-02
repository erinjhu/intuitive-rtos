/** Extracts queue, semaphore, mutex and software timer creation calls, FreeRTOS and CMSIS. */
import { findCalls, type CallSite } from './calls';
import { evaluateConstant, type MacroTable } from './macros';
import { readContext } from './returnCheck';
import { maskSource, type MaskedSource } from './source';
import { isHandleUsed } from './usage';

export type PrimitiveKind =
  | 'Queue'
  | 'Binary Semaphore'
  | 'Mutex'
  | 'Counting Semaphore'
  | 'Software Timer';

export interface PrimitiveInfo {
  /** 1-indexed line of the call. */
  line: number;
  handleVar: string;
  kind: PrimitiveKind;
  /** The creation API, such as `xQueueCreate` or `osSemaphoreNew`. */
  createdBy: string;
  /** Queue length, semaphore count or timer period. */
  length: string;
  /** Item size, initial count, mode or timer auto-reload flag. */
  itemSize: string;
  used: boolean;
  /** Secondary text for the tooltip: the API, and what the columns do not show. */
  detail: string;
}

type Shape = Pick<PrimitiveInfo, 'kind' | 'length' | 'itemSize'> & { note?: string };
type ShapeOf = (call: CallSite, macros: MacroTable) => Shape;

const NONE = '—';
const arg = (call: CallSite, index: number): string => call.args[index] || NONE;

const queue = (call: CallSite): Shape => ({
  kind: 'Queue',
  length: arg(call, 0),
  itemSize: arg(call, 1),
});
const binary = (): Shape => ({ kind: 'Binary Semaphore', length: '1', itemSize: '0 bytes (sync)' });
const mutex = (): Shape => ({ kind: 'Mutex', length: '1', itemSize: 'Mutex' });
const counting = (call: CallSite): Shape => ({
  kind: 'Counting Semaphore',
  length: arg(call, 0),
  itemSize: arg(call, 1),
  note: `max count ${arg(call, 0)}, initial count ${arg(call, 1)}`,
});
/** `osSemaphoreNew(max_count, initial_count, &attr)`: one slot is binary, more is counting. */
const cmsisSemaphore: ShapeOf = (call, macros) => ({
  ...counting(call),
  kind: evaluateConstant(call.args[0] ?? '', macros) === 1 ? 'Binary Semaphore' : 'Counting Semaphore',
});
const timer = (call: CallSite): Shape => ({
  kind: 'Software Timer',
  length: arg(call, 1),
  itemSize: arg(call, 2),
  note: `callback ${arg(call, 4)}`,
});

const SHAPES: Record<string, ShapeOf> = {
  xQueueCreate: queue,
  xQueueCreateStatic: queue,
  osMessageQueueNew: queue, // (msg_count, msg_size, &attr)
  osMutexNew: mutex,
  osSemaphoreNew: cmsisSemaphore,
  xSemaphoreCreateBinary: binary,
  xSemaphoreCreateBinaryStatic: binary,
  xSemaphoreCreateMutex: mutex,
  xSemaphoreCreateMutexStatic: mutex,
  xSemaphoreCreateCounting: counting,
  xSemaphoreCreateCountingStatic: counting,
  xTimerCreate: timer,
  xTimerCreateStatic: timer,
};

/** `macros` tell a binary CMSIS semaphore (max count 1) from a counting one. */
export function parsePrimitives(source: string, macros: MacroTable = new Map()): PrimitiveInfo[] {
  const masked = maskSource(source);
  return findCalls(masked, Object.keys(SHAPES)).map((call) => toPrimitive(masked, call, macros));
}

function toPrimitive(masked: MaskedSource, call: CallSite, macros: MacroTable): PrimitiveInfo {
  const { note, ...shape } = SHAPES[call.name](call, macros);
  const { before, assignedTo, discarded } = readContext(masked.code, call);
  const handle = discarded ? undefined : assignedTo?.replace(/\s*(\.|->)\s*/g, '$1');

  return {
    line: call.line,
    handleVar: handle?.replace(/^\./, '') ?? NONE,
    ...shape,
    createdBy: call.name,
    used: handle
      ? isHandleUsed(masked.references, handle, call)
      : !discarded && isPassedOn(before),
    detail: note ? `${call.name}: ${note}` : call.name,
  };
}

/** Without a handle variable, the object is still used if returned or passed to a function. */
function isPassedOn(before: string): boolean {
  const isCheck = /\b(?:if|while|configASSERT|assert)\s*\($/.test(before);
  return /\breturn$|,$/.test(before) || (/\w\s*\($/.test(before) && !isCheck);
}
