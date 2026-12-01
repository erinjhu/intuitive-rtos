/** Reveals and highlights a source line in the editor group that already shows the document. */
import * as vscode from 'vscode';

/** Disposing removes the current line highlight. */
let highlight: vscode.Disposable | undefined;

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
  highlightLine(editor, range);
}

/** Marks one line until the next jump, or until the user clicks or types in that editor. */
function highlightLine(editor: vscode.TextEditor, range: vscode.Range): void {
  highlight?.dispose();
  const decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    borderColor: new vscode.ThemeColor('focusBorder'),
    borderStyle: 'solid',
    borderWidth: '1px',
    overviewRulerColor: new vscode.ThemeColor('focusBorder'),
    overviewRulerLane: vscode.OverviewRulerLane.Full,
  });
  editor.setDecorations(decoration, [range]);

  const listener = vscode.window.onDidChangeTextEditorSelection((event) => {
    // The jump's own selection change is neither keyboard nor mouse.
    const byUser =
      event.kind === vscode.TextEditorSelectionChangeKind.Keyboard ||
      event.kind === vscode.TextEditorSelectionChangeKind.Mouse;
    if (byUser && event.textEditor.document === editor.document) {
      highlight?.dispose();
      highlight = undefined;
    }
  });
  highlight = vscode.Disposable.from(decoration, listener);
}

/** Brings the document into view without moving focus or the cursor. */
export async function showDocument(document: vscode.TextDocument): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(document, {
    viewColumn: columnFor(document),
    preserveFocus: true,
  });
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
