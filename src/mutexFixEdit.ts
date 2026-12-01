/** Checks and applies a suggested mutex fix. */
import * as vscode from 'vscode';
import { revealLine } from './editorNavigation';
import { isCurrentFix } from './parser/mutexFix';
import { trackMutexCalls } from './parser/mutexTracker';
import type { FixPreview } from './previewState';

type Fix = Pick<FixPreview, 'rowId' | 'targetLine' | 'insertText'>;

/** Only edits that the current text still suggests: the file may have changed since parsing. */
export function isFixCurrent(
  document: vscode.TextDocument,
  { rowId, targetLine, insertText }: Fix,
): boolean {
  const source = document.getText();
  const calls = trackMutexCalls(source);
  const call = calls.find((candidate) => candidate.id === rowId);
  return call !== undefined && isCurrentFix(source, calls, call.line, targetLine, insertText);
}

export async function applyMutexFix(document: vscode.TextDocument, fix: Fix): Promise<void> {
  if (!isFixCurrent(document, fix)) {
    warnStale();
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.insert(document.uri, new vscode.Position(fix.targetLine - 1, 0), fix.insertText);
  if (await vscode.workspace.applyEdit(edit)) {
    await revealLine(document, fix.targetLine);
  } else {
    void vscode.window.showWarningMessage('rtos-sim: VS Code could not apply the edit.');
  }
}

export function warnStale(): void {
  void vscode.window.showWarningMessage(
    'rtos-sim: the file changed, so nothing was inserted. The suggestions are refreshed.',
  );
}
