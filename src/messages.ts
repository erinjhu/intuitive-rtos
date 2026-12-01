/** Message contract between the extension host and the Webview. Carries file basenames only. */
import type { ParseSummary } from './parser';

export type WebviewToHost = { command: 'ready' } | { command: 'parseCode' };

export type HostToWebview =
  | { command: 'target'; fileName: string | null }
  | { command: 'parseResult'; fileName: string; summary: ParseSummary }
  | { command: 'parseError'; message: string };
