/** Stable identities for mutex calls, and the in-memory list of ignored ones. */
import { enclosingFunction, innermostBlock, lineStart, type Block } from './blocks';
import type { CallSite } from './calls';

/**
 * A key per call that survives lines moving: function, handle, status and statement text,
 * plus the position among identical statements. The count of identical statements is part of
 * the key, so adding or removing one brings ignored warnings back instead of moving them to
 * a different call.
 */
export function mutexCallKeys(
  code: string,
  blocks: readonly Block[],
  sites: readonly CallSite[],
  calls: readonly { mutexName: string; status: string }[],
): string[] {
  const signatures = sites.map((site, index) => {
    const fn = enclosingFunction(innermostBlock(blocks, site.start));
    const statement = code
      .slice(lineStart(code, site.start), site.end + 1)
      .replace(/\s+/g, ' ')
      .trim();
    return JSON.stringify([fn?.name ?? '', calls[index].mutexName, calls[index].status, statement]);
  });
  const totals = new Map<string, number>();
  for (const signature of signatures) {
    totals.set(signature, (totals.get(signature) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return signatures.map((signature) => {
    const position = (seen.get(signature) ?? 0) + 1;
    seen.set(signature, position);
    return `${signature}#${position}/${totals.get(signature)}`;
  });
}

/** Ignored call keys per document, for this session only. Nothing is written to disk. */
export class IgnoreStore {
  private readonly documents = new Map<string, Set<string>>();

  ignore(documentId: string, callKey: string): void {
    this.documents.set(documentId, (this.documents.get(documentId) ?? new Set()).add(callKey));
  }

  restore(documentId: string): void {
    this.documents.delete(documentId);
  }

  keys(documentId: string): string[] {
    return [...(this.documents.get(documentId) ?? [])];
  }
}
