/** Pure static-parser entry point. Must not import `vscode`. */
import { parsePrimitives, type PrimitiveInfo } from './primitives';
import { buildPriorityLadder, type PriorityLadder } from './priority';
import { parseTasks, type TaskInfo } from './tasks';

export { evaluatePriority } from './priority';
export type { PrimitiveInfo, PrimitiveKind } from './primitives';
export type { LadderEntry, PriorityLadder } from './priority';
export type { TaskInfo, TaskKind } from './tasks';

export interface ParseResult {
  tasks: TaskInfo[];
  ladder: PriorityLadder;
  primitives: PrimitiveInfo[];
}

export function isCSourceFile(fileName: string): boolean {
  return /\.c$/i.test(fileName);
}

export function parseSource(source: string): ParseResult {
  const tasks = parseTasks(source);
  return { tasks, ladder: buildPriorityLadder(tasks), primitives: parsePrimitives(source) };
}
