/** Pure static-parser entry point. Must not import `vscode`. */

export interface ParseSummary {
  lineCount: number;
  charCount: number;
}

export function isCSourceFile(fileName: string): boolean {
  return /\.c$/i.test(fileName);
}

/** Placeholder: reports the size of the input until FreeRTOS extraction is implemented. */
export function parseSource(source: string): ParseSummary {
  const lines = source.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  return { lineCount: lines.length, charCount: source.length };
}
