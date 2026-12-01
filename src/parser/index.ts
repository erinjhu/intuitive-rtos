/** Pure static-parser entry point. Must not import `vscode`. */
import { collectDeclarations } from './declarations';
import { trackMutexCalls, type MutexCall } from './mutexTracker';
import { parsePrimitives, type PrimitiveInfo } from './primitives';
import { buildPriorityLadder, type PriorityLadder } from './priority';
import { buildQueueRings, type QueueRing } from './queueRings';
import { parseTasks, type TaskInfo } from './tasks';

export { evaluatePriority } from './priority';
export type { PrimitiveInfo, PrimitiveKind } from './primitives';
export type { MutexCall, MutexStatus } from './mutexTracker';
export type { LadderEntry, PriorityLadder } from './priority';
export type { QueueRing, SizeSource } from './queueRings';
export type { TaskInfo, TaskKind } from './tasks';

export interface ParseResult {
  tasks: TaskInfo[];
  ladder: PriorityLadder;
  primitives: PrimitiveInfo[];
  queueRings: QueueRing[];
  mutexCalls: MutexCall[];
}

export function isCSourceFile(fileName: string): boolean {
  return /\.c$/i.test(fileName);
}

/** `headers` supply macros and types only; calls are listed from `source` alone. */
export function parseSource(source: string, headers: readonly string[] = []): ParseResult {
  const tasks = parseTasks(source);
  const primitives = parsePrimitives(source);
  return {
    tasks,
    ladder: buildPriorityLadder(tasks),
    primitives,
    queueRings: buildQueueRings(primitives, collectDeclarations(source, headers)),
    mutexCalls: trackMutexCalls(source),
  };
}
