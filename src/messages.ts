/** Message contract between the extension host and the Webview. Carries file basenames only. */
import type { ParseResult } from './parser';

export type WebviewToHost =
  | { command: 'ready' }
  | { command: 'parseCode' }
  | { command: 'jumpToLine'; line: number };

export type HostToWebview =
  /** `targetId` changes with the document, even between files that share a name. */
  | { command: 'target'; fileName: string | null; targetId: number }
  | { command: 'parseResult'; fileName: string; result: ParseResult }
  | { command: 'parseError'; message: string };
