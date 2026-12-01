/** Command registration, Webview lifecycle, and message routing. */
import * as path from 'node:path';
import * as vscode from 'vscode';
import { revealLine } from './editorNavigation';
import { readLocalHeaders } from './headers';
import type { HostToWebview, WebviewToHost } from './messages';
import { parseSource } from './parser';
import { TargetTracker } from './targetTracker';
import { getWebviewHtml } from './webview/html';

let panel: vscode.WebviewPanel | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const tracker = new TargetTracker();

  context.subscriptions.push(
    tracker,
    tracker.onDidChange(() => postTarget(tracker)),
    vscode.commands.registerCommand('rtos-sim.open', () => openInspector(context, tracker)),
    { dispose: () => panel?.dispose() },
  );
}

export function deactivate(): void {}

function openInspector(context: vscode.ExtensionContext, tracker: TargetTracker): void {
  if (panel) {
    panel.reveal(undefined, true);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    'rtos-sim.inspector',
    'FreeRTOS Inspector',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, localResourceRoots: [] },
  );

  panel.webview.onDidReceiveMessage(
    (message: WebviewToHost) => handleMessage(message, tracker),
    undefined,
    context.subscriptions,
  );
  panel.onDidDispose(() => (panel = undefined), undefined, context.subscriptions);
  panel.webview.html = getWebviewHtml(panel.webview.cspSource);
}

function handleMessage(message: WebviewToHost, tracker: TargetTracker): void {
  switch (message.command) {
    case 'ready':
      postTarget(tracker);
      break;
    case 'parseCode':
      void parseTarget(tracker);
      break;
    case 'jumpToLine':
      if (tracker.document) {
        void revealLine(tracker.document, message.line);
      }
      break;
  }
}

async function parseTarget(tracker: TargetTracker): Promise<void> {
  const document = tracker.document;
  if (!document) {
    post({ command: 'parseError', message: 'Open a .c file, then click "parse code".' });
    return;
  }
  const headers = await readLocalHeaders(document);
  // The target may have changed while headers were being read.
  if (tracker.document !== document) {
    return;
  }
  post({
    command: 'parseResult',
    fileName: path.basename(document.fileName),
    result: parseSource(document.getText(), headers),
  });
}

function postTarget(tracker: TargetTracker): void {
  const document = tracker.document;
  const fileName = document ? path.basename(document.fileName) : null;
  post({ command: 'target', fileName, targetId: tracker.id });
}

function post(message: HostToWebview): void {
  void panel?.webview.postMessage(message);
}
