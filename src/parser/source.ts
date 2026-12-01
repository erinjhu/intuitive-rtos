/**
 * Prepares C source for scanning. Removed characters become spaces and newlines are kept,
 * so every offset and line number still matches the original file.
 */

export interface MaskedSource {
  /** Comments, preprocessor directives and `#if 0` blocks blanked. Used to read arguments. */
  text: string;
  /** Like `text`, with string and character literal contents blanked too. Used to find syntax. */
  code: string;
  /** Like `code`, but keeping preprocessor directives. Used to find references in macros. */
  references: string;
}

export function maskSource(source: string): MaskedSource {
  const text = source.split('');
  const code = source.split('');
  const blank = (target: string[], from: number, to: number): void => {
    for (let i = from; i < to; i++) {
      if (target[i] !== '\n' && target[i] !== '\r') {
        target[i] = ' ';
      }
    }
  };

  let i = 0;
  while (i < source.length) {
    const pair = source.slice(i, i + 2);
    if (pair === '//' || pair === '/*') {
      const end = pair === '//' ? lineCommentEnd(source, i) : blockCommentEnd(source, i);
      blank(text, i, end);
      blank(code, i, end);
      i = end;
    } else if (source[i] === '"' || source[i] === "'") {
      const end = literalEnd(source, i);
      blank(code, i + 1, source[end - 1] === source[i] ? end - 1 : end);
      i = end;
    } else {
      i++;
    }
  }

  const references = code.slice();
  for (const { from, to, disabled } of inactiveRanges(code.join(''))) {
    blank(text, from, to);
    blank(code, from, to);
    if (disabled) {
      blank(references, from, to);
    }
  }
  return { text: text.join(''), code: code.join(''), references: references.join('') };
}

function lineCommentEnd(source: string, start: number): number {
  let newline = source.indexOf('\n', start);
  // A trailing backslash continues a `//` comment onto the next line.
  while (newline !== -1 && /\\\r?$/.test(source.slice(start, newline))) {
    newline = source.indexOf('\n', newline + 1);
  }
  return newline === -1 ? source.length : newline;
}

function blockCommentEnd(source: string, start: number): number {
  const close = source.indexOf('*/', start + 2);
  return close === -1 ? source.length : close + 2;
}

/** Offset just past the closing quote, or the end of the line for an unterminated literal. */
function literalEnd(source: string, start: number): number {
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === '\\') {
      i++;
    } else if (source[i] === source[start]) {
      return i + 1;
    } else if (source[i] === '\n') {
      return i;
    }
  }
  return source.length;
}

/** Lines holding preprocessor directives or code disabled with `#if 0`. */
function inactiveRanges(code: string): { from: number; to: number; disabled: boolean }[] {
  const ranges: { from: number; to: number; disabled: boolean }[] = [];
  const lines = code.split('\n');
  let offset = 0;
  let continued = false;
  /** Conditional nesting depth inside an `#if 0` block; 0 means the code is active. */
  let disabled = 0;

  for (const line of lines) {
    const isDirective: boolean = continued || /^\s*#/.test(line);
    const directive = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line);
    if (directive) {
      const [, name, condition] = directive;
      if (disabled === 0) {
        disabled = name === 'if' && condition === '0' ? 1 : 0;
      } else if (name.startsWith('if')) {
        disabled++;
      } else if (name === 'endif') {
        disabled--;
      } else if ((name === 'else' || name === 'elif') && disabled === 1) {
        disabled = 0;
      }
    }
    if (isDirective || disabled > 0) {
      ranges.push({ from: offset, to: offset + line.length, disabled: disabled > 0 });
    }
    continued = isDirective && /\\\r?$/.test(line);
    offset += line.length + 1;
  }
  return ranges;
}
