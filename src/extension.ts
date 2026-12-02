/** Command registration, Webview lifecycle, and message routing. */
import * as path from 'node:path';
import * as vscode from 'vscode';
import { revealLine } from './editorNavigation';
import { readFreeRtosConfig } from './configLookup';
import { readLocalHeaders } from './headers';
import type { HostToWebview, InsertMutexFix, WebviewToHost } from './messages';
import { applyMutexFix, warnStale } from './mutexFixEdit';
import { MutexPreview } from './mutexPreview';
import { parseSource } from './parser';
import { IgnoreStore } from './parser/mutexIgnore';
import { SemaphoreMarks } from './parser/semaphores';
import { TargetTracker } from './targetTracker';
import { getWebviewHtml } from './webview/html';

let panel: vscode.WebviewPanel | undefined;

interface Session {
  tracker: TargetTracker;
  preview: MutexPreview;
  ignored: IgnoreStore;
  semaphores: SemaphoreMarks;
}

export function activate(context: vscode.ExtensionContext): void {
  const tracker = new TargetTracker();
  const preview = new MutexPreview((activeRowId) =>
    post({ command: 'previewStateChanged', activeRowId }),
  );
  const session: Session = {
    tracker,
    preview,
    ignored: new IgnoreStore(),
    semaphores: new SemaphoreMarks(),
  };

  context.subscriptions.push(
    tracker,
    preview,
    tracker.onDidChange(() => {
      preview.clear();
      postTarget(tracker);
    }),
    vscode.commands.registerCommand('rtos-sim.open', () => openInspector(context, session)),
    { dispose: () => panel?.dispose() },
  );
}

export function deactivate(): void {}

function openInspector(context: vscode.ExtensionContext, session: Session): void {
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
    (message: WebviewToHost) => handleMessage(message, session),
    undefined,
    context.subscriptions,
  );
  panel.onDidDispose(
    () => {
      panel = undefined;
      session.preview.clear();
    },
    undefined,
    context.subscriptions,
  );
  panel.webview.html = getWebviewHtml(panel.webview.cspSource);
}

function handleMessage(message: WebviewToHost, session: Session): void {
  const { tracker, preview } = session;
  switch (message.command) {
    case 'ready':
      postTarget(tracker);
      postRowChoices(session);
      post({ command: 'previewStateChanged', activeRowId: preview.activeRowId });
      break;
    case 'parseCode':
      void parseTarget(session);
      break;
    case 'jumpToLine':
      if (tracker.document) {
        void revealLine(tracker.document, message.line);
      }
      break;
    case 'previewMutexFix':
      if (tracker.document) {
        // A fix the file no longer offers means the table is out of date.
        void preview.show(tracker.document, message).then((current) => {
          return current ? undefined : parseTarget(session);
        });
      }
      break;
    case 'cancelMutexFix':
      preview.clear();
      break;
    case 'insertMutexFix':
      void insertFix(message, session);
      break;
    case 'ignoreMutexFix':
      if (tracker.document) {
        // Ignoring the previewed row cancels its preview; other previews stay.
        if (preview.activeRowId === message.rowId) {
          preview.clear();
        }
        session.ignored.ignore(tracker.document.uri.toString(), message.key);
        postRowChoices(session);
      }
      break;
    case 'restoreIgnoredMutexes':
      if (tracker.document) {
        session.ignored.restore(tracker.document.uri.toString());
        postRowChoices(session);
      }
      break;
    case 'markSemaphore':
      if (tracker.document) {
        if (preview.activeRowId !== null && message.rowIds.includes(preview.activeRowId)) {
          preview.clear();
        }
        session.semaphores.mark(tracker.document.uri.toString(), message.handle);
        postRowChoices(session);
      }
      break;
    case 'unmarkSemaphores':
      if (tracker.document) {
        session.semaphores.unmarkAll(tracker.document.uri.toString());
        postRowChoices(session);
      }
      break;
  }
}

/** Inserts only the edit currently being previewed, then refreshes the results. */
async function insertFix(message: InsertMutexFix, session: Session): Promise<void> {
  const document = session.preview.take(message);
  if (document && document === session.tracker.document) {
    await applyMutexFix(document, message);
  } else {
    warnStale();
  }
  await parseTarget(session);
}

async function parseTarget(session: Session): Promise<void> {
  const { tracker, preview } = session;
  const document = tracker.document;
  if (!document) {
    post({ command: 'parseError', message: 'Open a .c file, then click "parse code".' });
    return;
  }
  const headers = await readLocalHeaders(document);
  const config = await readFreeRtosConfig(document);
  // The target may have changed while headers were being read.
  if (tracker.document !== document) {
    return;
  }
  // Row ids belong to one parse result.
  preview.clear();
  postRowChoices(session);
  post({
    command: 'parseResult',
    fileName: path.basename(document.fileName),
    result: parseSource(document.getText(), headers, config),
  });
}

function postTarget(tracker: TargetTracker): void {
  const document = tracker.document;
  const fileName = document ? path.basename(document.fileName) : null;
  post({ command: 'target', fileName, targetId: tracker.id });
}

/** Sends the user's per-document choices: ignored warnings and marked semaphores. */
function postRowChoices({ tracker, ignored, semaphores }: Session): void {
  const id = tracker.document?.uri.toString();
  post({ command: 'ignoredMutexesChanged', keys: id ? ignored.keys(id) : [] });
  post({ command: 'markedSemaphoresChanged', handles: id ? semaphores.handles(id) : [] });
}

function post(message: HostToWebview): void {
  void panel?.webview.postMessage(message);
}
