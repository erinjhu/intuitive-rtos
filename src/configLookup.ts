/**
 * Finds a local `FreeRTOSConfig.h` for the heap budget. Read-only and offline, and limited to
 * the workspace folder (or the file's own directory when there is no workspace).
 */
import * as path from 'node:path';
import * as vscode from 'vscode';

const CONFIG_NAME = 'FreeRTOSConfig.h';
const MAX_BYTES = 1024 * 1024;

/** The config text: the one beside the file, else the only one in the workspace. Else undefined. */
export async function readFreeRtosConfig(document: vscode.TextDocument): Promise<string | undefined> {
  if (document.uri.scheme !== 'file') {
    return undefined;
  }
  const directory = path.dirname(document.uri.fsPath);
  const beside = vscode.Uri.file(path.join(directory, CONFIG_NAME));
  if (await exists(beside)) {
    return read(beside);
  }
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (!folder) {
    return undefined;
  }
  const matches = await vscode.workspace.findFiles(
    new vscode.RelativePattern(folder, `**/${CONFIG_NAME}`),
    '**/node_modules/**',
    2,
  );
  return matches.length === 1 ? read(matches[0]) : undefined;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    return (await vscode.workspace.fs.stat(uri)).type === vscode.FileType.File;
  } catch {
    return false;
  }
}

/** Prefers the editor's copy, so unsaved changes count. */
async function read(uri: vscode.Uri): Promise<string | undefined> {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === uri.fsPath);
  if (open) {
    return open.getText();
  }
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    return stat.size > MAX_BYTES
      ? undefined
      : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}
