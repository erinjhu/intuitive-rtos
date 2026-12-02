/** Shows a proposed mutex fix as an editor decoration. The document is never modified. */
import * as vscode from 'vscode';
import { showDocument } from './editorNavigation';
import type { PreviewMutexFix } from './messages';
import { isFixCurrent } from './mutexFixEdit';
import { previewAnchor, PreviewState, type FixPreview } from './previewState';

export class MutexPreview implements vscode.Disposable {
  private readonly state: PreviewState;
  private document: vscode.TextDocument | undefined;
  private editor: vscode.TextEditor | undefined;
  private readonly subscriptions: vscode.Disposable[];

  private readonly decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('diffEditor.insertedLineBackground'),
    borderColor: new vscode.ThemeColor('editorGutter.addedBackground'),
    borderStyle: 'dashed',
    borderWidth: '0 0 2px 0',
    overviewRulerColor: new vscode.ThemeColor('editorGutter.addedBackground'),
    overviewRulerLane: vscode.OverviewRulerLane.Full,
  });

  constructor(onChange: (activeRowId: number | null) => void) {
    this.state = new PreviewState((activeRowId) => {
      if (activeRowId === null) {
        this.editor?.setDecorations(this.decoration, []);
        this.editor = undefined;
      }
      onChange(activeRowId);
    });

    this.subscriptions = [
      this.decoration,
      // `undefined` means focus moved to the Webview, which keeps the preview.
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor && editor.document !== this.document) {
          this.clear();
        }
      }),
      // Any edit can shift line numbers.
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === this.document && event.contentChanges.length > 0) {
          this.clear();
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (document === this.document) {
          this.clear();
        }
      }),
    ];
  }

  get activeRowId(): number | null {
    return this.state.active?.rowId ?? null;
  }

  /** False if the document no longer offers this fix, so the results are out of date. */
  async show(document: vscode.TextDocument, message: PreviewMutexFix): Promise<boolean> {
    const { rowId, targetLine, insertText, label } = message;
    const preview: FixPreview = { rowId, targetLine, insertText, label };
    const activate = this.state.begin(preview);
    if (!isFixCurrent(document, preview)) {
      return false;
    }
    this.document = document;
    const version = document.version;
    const editor = await showDocument(document);
    if (document.version !== version || !activate()) {
      return true;
    }
    if (this.editor && this.editor !== editor) {
      this.editor.setDecorations(this.decoration, []); // The preview being replaced.
    }
    this.editor = editor;
    this.decorate(editor, preview);
    return true;
  }

  /** The previewed edit, if `message` still matches it. The preview is cleared either way. */
  take(message: Omit<FixPreview, 'label'>): vscode.TextDocument | undefined {
    const document = this.state.isShowing(message) ? this.document : undefined;
    this.clear();
    return document;
  }

  clear(): void {
    this.state.clear();
  }

  dispose(): void {
    this.clear();
    this.subscriptions.forEach((subscription) => subscription.dispose());
  }

  private decorate(editor: vscode.TextEditor, preview: FixPreview): void {
    const { line, position, text } = previewAnchor(preview);
    const range = editor.document.lineAt(line - 1).range;
    editor.setDecorations(this.decoration, [
      {
        range,
        hoverMessage: `Preview only: ${preview.label}`,
        renderOptions: {
          after: {
            contentText: `⟵ preview, inserts ${position}:  ${text}`,
            color: new vscode.ThemeColor('editorCodeLens.foreground'),
            fontStyle: 'italic',
            margin: '0 0 0 3em',
          },
        },
      },
    ]);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
}
