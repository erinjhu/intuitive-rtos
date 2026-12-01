/** Pure static-parser entry point. Must not import `vscode`. */
import { parseTasks, type TaskInfo } from './tasks';

export type { TaskInfo, TaskKind } from './tasks';

export interface ParseResult {
  tasks: TaskInfo[];
}

export function isCSourceFile(fileName: string): boolean {
  return /\.c$/i.test(fileName);
}

export function parseSource(source: string): ParseResult {
  return { tasks: parseTasks(source) };
}
