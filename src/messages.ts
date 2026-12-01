/** Message contract between the extension host and the Webview. Carries file basenames only. */
import type { ParseResult } from './parser';

export interface PreviewMutexFix {
  command: 'previewMutexFix';
  /** `id` of the unmatched call in the latest parse result. */
  rowId: number;
  targetLine: number;
  insertText: string;
  label: string;
}

export interface InsertMutexFix {
  command: 'insertMutexFix';
  rowId: number;
  targetLine: number;
  insertText: string;
}

export type WebviewToHost =
  | { command: 'ready' }
  | { command: 'parseCode' }
  | { command: 'jumpToLine'; line: number }
  | PreviewMutexFix
  | { command: 'cancelMutexFix' }
  | InsertMutexFix
  | { command: 'ignoreMutexFix'; rowId: number; key: string }
  | { command: 'restoreIgnoredMutexes' }
  /** `rowIds` are all calls on `handle` in the latest parse result. */
  | { command: 'markSemaphore'; handle: string; rowIds: number[] }
  | { command: 'unmarkSemaphores' };

export type HostToWebview =
  /** `targetId` changes with the document, even between files that share a name. */
  | { command: 'target'; fileName: string | null; targetId: number }
  | { command: 'parseResult'; fileName: string; result: ParseResult }
  | { command: 'parseError'; message: string }
  | { command: 'previewStateChanged'; activeRowId: number | null }
  /** `MutexCall.key` values ignored in the target document. */
  | { command: 'ignoredMutexesChanged'; keys: string[] }
  /** Handles marked as semaphores in the target document. */
  | { command: 'markedSemaphoresChanged'; handles: string[] };
