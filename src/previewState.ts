/** Which mutex fix is being previewed. No `vscode` dependency, so it can be unit tested. */

export interface FixPreview {
  rowId: number;
  /** 1-indexed line number the inserted line would have. */
  targetLine: number;
  insertText: string;
  label: string;
}

export class PreviewState {
  private current: FixPreview | null = null;
  private generation = 0;

  constructor(private readonly onChange: (activeRowId: number | null) => void) {}

  get active(): FixPreview | null {
    return this.current;
  }

  /**
   * Starts a new preview. The returned function activates it, unless a later `begin` or
   * `clear` came first (for example while the editor was still opening). A preview that is
   * already showing stays until the new one replaces it, so switching between fixes never
   * reports "no preview" in between.
   */
  begin(preview: FixPreview): () => boolean {
    const generation = ++this.generation;
    return () => {
      if (generation !== this.generation) {
        return false;
      }
      this.current = preview;
      this.onChange(preview.rowId);
      return true;
    };
  }

  clear(): void {
    this.generation++;
    if (this.current) {
      this.current = null;
      this.onChange(null);
    }
  }

  /** True only for the exact edit on screen, so nothing is inserted that was not previewed. */
  isShowing({ rowId, targetLine, insertText }: Omit<FixPreview, 'label'>): boolean {
    const active = this.current;
    return (
      active !== null &&
      active.rowId === rowId &&
      active.targetLine === targetLine &&
      active.insertText === insertText
    );
  }
}

/**
 * Decorations cannot add a line, so the preview marks the line the insertion follows.
 * Only an insertion at the very top of the file marks the line it precedes.
 */
export function previewAnchor(preview: Pick<FixPreview, 'targetLine' | 'insertText'>): {
  line: number;
  position: 'above' | 'below';
  text: string;
} {
  const below = preview.targetLine > 1;
  return {
    line: below ? preview.targetLine - 1 : 1,
    position: below ? 'below' : 'above',
    text: preview.insertText.trim(),
  };
}
