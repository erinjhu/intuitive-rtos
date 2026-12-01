/** Reveals a source line in the editor group that already shows the document. */
import * as vscode from 'vscode';

export async function revealLine(document: vscode.TextDocument, line: number): Promise<void> {
  if (!Number.isInteger(line) || line < 1) {
    return;
  }
  // The file may have been edited since it was parsed.
  const range = document.lineAt(Math.min(line, document.lineCount) - 1).range;
  const editor = await vscode.window.showTextDocument(document, {
    viewColumn: columnFor(document),
    selection: range,
  });
  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

function columnFor(document: vscode.TextDocument): vscode.ViewColumn {
  const uri = document.uri.toString();
  const visible = vscode.window.visibleTextEditors.find((editor) => editor.document === document);
  const group = vscode.window.tabGroups.all.find((candidate) =>
    candidate.tabs.some(
      (tab) => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri,
    ),
  );
  return visible?.viewColumn ?? group?.viewColumn ?? vscode.ViewColumn.One;
}
