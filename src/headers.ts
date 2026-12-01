/**
 * Reads the local headers a C file includes. Read-only and offline, and limited to the
 * workspace folder (or the file's own directory when there is no workspace).
 */
import * as path from 'node:path';
import * as vscode from 'vscode';
import { findLocalIncludes } from './parser/declarations';

const MAX_HEADERS = 64;
const MAX_BYTES = 1024 * 1024;

/** Header texts, with each header's own includes before it. */
export async function readLocalHeaders(document: vscode.TextDocument): Promise<string[]> {
  if (document.uri.scheme !== 'file') {
    return [];
  }
  const root =
    vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath ??
    path.dirname(document.uri.fsPath);
  const seen = new Set<string>();
  const texts: string[] = [];

  const visit = async (source: string, directory: string): Promise<void> => {
    for (const include of findLocalIncludes(source)) {
      const file = await locate(include, directory, root);
      if (!file || seen.has(file.fsPath) || seen.size >= MAX_HEADERS) {
        continue;
      }
      seen.add(file.fsPath);
      const text = await read(file);
      if (text !== undefined) {
        await visit(text, path.dirname(file.fsPath));
        texts.push(text);
      }
    }
  };

  await visit(document.getText(), path.dirname(document.uri.fsPath));
  return texts;
}

/** Looks beside the including file first, then for a single match anywhere under `root`. */
async function locate(
  include: string,
  directory: string,
  root: string,
): Promise<vscode.Uri | undefined> {
  const beside = path.resolve(directory, include);
  if (isInside(root, beside) && (await exists(vscode.Uri.file(beside)))) {
    return vscode.Uri.file(beside);
  }
  // Only plain relative paths are safe to use as a search pattern.
  if (!/^[\w\-./]+$/.test(include) || include.split('/').includes('..')) {
    return undefined;
  }
  const matches = await vscode.workspace.findFiles(
    new vscode.RelativePattern(root, `**/${include}`),
    '**/node_modules/**',
    2,
  );
  // Two headers with the same name: do not guess which one the build uses.
  return matches.length === 1 ? matches[0] : undefined;
}

function isInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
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
