/** Pure static-parser entry point. Must not import `vscode`. */
import { buildCommGraph, type CommGraph } from './commGraph';
import { collectDeclarations } from './declarations';
import { estimateMemory, type MemoryEstimate } from './memoryEstimator';
import { trackIsrs, type IsrInfo } from './isrTracker';
import { suggestMutexFixes } from './mutexFix';
import { trackMutexCalls, type MutexCall } from './mutexTracker';
import { parsePrimitives, type PrimitiveInfo } from './primitives';
import { buildPriorityLadder, type PriorityLadder } from './priority';
import { buildQueueRings, type QueueRing } from './queueRings';
import { classifySemaphores } from './semaphores';
import { parseTasks, type TaskInfo } from './tasks';

export { evaluatePriority } from './priority';
export type { PrimitiveInfo, PrimitiveKind } from './primitives';
export type {
  CommGraph,
  GraphEdge,
  GraphEdgeKind,
  GraphEdgeVerb,
  GraphNode,
  GraphNodeKind,
} from './commGraph';
export type { MutexCall, MutexStatus } from './mutexTracker';
export type { FixPlan, FixSuggestion } from './mutexFix';
export type { IsrCaller, IsrInfo, IsrRtosCall } from './isrTracker';
export { HEAP_NOT_DETECTED } from './memoryEstimator';
export type { MemoryEstimate } from './memoryEstimator';
export type { LadderEntry, PriorityLadder } from './priority';
export type { QueueRing, SizeSource } from './queueRings';
export type { TaskInfo, TaskKind } from './tasks';

export interface ParseResult {
  tasks: TaskInfo[];
  ladder: PriorityLadder;
  primitives: PrimitiveInfo[];
  queueRings: QueueRing[];
  mutexCalls: MutexCall[];
  commGraph: CommGraph;
  memory: MemoryEstimate;
  isrs: IsrInfo[];
}

export function isCSourceFile(fileName: string): boolean {
  return /\.c$/i.test(fileName);
}

/**
 * `headers` supply macros and types only; calls are listed from `source` alone.
 * `freeRtosConfig` is the text of a local `FreeRTOSConfig.h`, used the same way.
 */
export function parseSource(
  source: string,
  headers: readonly string[] = [],
  freeRtosConfig?: string,
): ParseResult {
  const declarations = collectDeclarations(
    source,
    freeRtosConfig === undefined ? headers : [freeRtosConfig, ...headers],
  );
  const tasks = parseTasks(source, declarations.macros);
  const primitives = parsePrimitives(source, declarations.macros);
  // Semaphore calls need not pair, so they get no suggested fix.
  const mutexCalls = classifySemaphores(trackMutexCalls(source), primitives).map((call) =>
    call.unmatched && !call.role ? { ...call, fix: suggestMutexFixes(source, call) } : call,
  );
  const queueRings = buildQueueRings(primitives, declarations);
  return {
    tasks,
    ladder: buildPriorityLadder(tasks),
    primitives,
    queueRings,
    memory: estimateMemory(tasks, queueRings, declarations),
    mutexCalls,
    isrs: trackIsrs(source, tasks.map((task) => task.functionName)),
    commGraph: buildCommGraph(source, tasks, primitives, mutexCalls),
  };
}
