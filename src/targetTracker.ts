/** Remembers the most recently active `.c` document, even while the Webview has focus. */
import * as vscode from 'vscode';
import { isCSourceFile } from './parser';

export class TargetTracker implements vscode.Disposable {
  private current: vscode.TextDocument | undefined;
  private version = 0;
  private readonly changed = new vscode.EventEmitter<void>();
  private readonly subscriptions: vscode.Disposable[];

  readonly onDidChange = this.changed.event;

  constructor() {
    const initial = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors].find(
      (editor) => editor && isCSourceFile(editor.document.fileName),
    );
    this.current = initial?.document;

    this.subscriptions = [
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        // `undefined` (focus on a Webview) and non-C files keep the previous target.
        if (editor && isCSourceFile(editor.document.fileName)) {
          this.set(editor.document);
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (document === this.current) {
          this.set(undefined);
        }
      }),
      // Closing a tab does not close its document right away, so watch tabs too.
      vscode.window.tabGroups.onDidChangeTabs((event) => {
        if (event.closed.some((tab) => this.showsTarget(tab)) && !this.hasTargetTab()) {
          this.set(undefined);
        }
      }),
    ];
  }

  get document(): vscode.TextDocument | undefined {
    return this.current;
  }

  /** Increments each time the target document changes. */
  get id(): number {
    return this.version;
  }

  dispose(): void {
    this.subscriptions.forEach((subscription) => subscription.dispose());
    this.changed.dispose();
  }

  private set(document: vscode.TextDocument | undefined): void {
    if (document !== this.current) {
      this.current = document;
      this.version++;
      this.changed.fire();
    }
  }

  private showsTarget(tab: vscode.Tab): boolean {
    return (
      tab.input instanceof vscode.TabInputText &&
      tab.input.uri.toString() === this.current?.uri.toString()
    );
  }

  private hasTargetTab(): boolean {
    return vscode.window.tabGroups.all.some((group) =>
      group.tabs.some((tab) => this.showsTarget(tab)),
    );
  }
}
