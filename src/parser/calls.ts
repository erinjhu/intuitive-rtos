/** Finds calls to named C functions and splits their argument lists. */
import type { MaskedSource } from './source';

export interface CallSite {
  name: string;
  /** 1-indexed line of the function name. */
  line: number;
  /** Offset of the function name. */
  start: number;
  /** Offset of the closing parenthesis. */
  end: number;
  args: string[];
}

/** Returns the text just before `index`, without trailing whitespace. */
export function lookBehind(code: string, index: number): string {
  let end = index;
  while (end > 0 && /\s/.test(code[end - 1])) {
    end--;
  }
  return code.slice(Math.max(0, end - 200), end);
}

export function findCalls(source: MaskedSource, names: readonly string[]): CallSite[] {
  const pattern = new RegExp(`\\b(${names.join('|')})\\s*\\(`, 'g');
  const calls: CallSite[] = [];
  let line = 1;
  let counted = 0;

  for (const match of source.code.matchAll(pattern)) {
    const start = match.index;
    if (isDeclaration(source.code, start)) {
      continue;
    }
    const parsed = readArguments(source, start + match[0].length - 1);
    if (!parsed) {
      continue;
    }
    for (; counted < start; counted++) {
      if (source.code[counted] === '\n') {
        line++;
      }
    }
    calls.push({ name: match[1], line, start, ...parsed });
  }
  return calls;
}

/** A type name directly before the function name means a prototype or definition, not a call. */
function isDeclaration(code: string, start: number): boolean {
  const word = /([A-Za-z_]\w*)$/.exec(lookBehind(code, start))?.[1];
  return word !== undefined && !['return', 'else', 'do'].includes(word);
}

function readArguments(source: MaskedSource, open: number): { end: number; args: string[] } | null {
  const args: string[] = [];
  let depth = 0;
  let argStart = open + 1;
  const push = (end: number): void => {
    args.push(source.text.slice(argStart, end).replace(/\s*\r?\n\s*/g, ' ').trim());
    argStart = end + 1;
  };

  for (let i = open; i < source.code.length; i++) {
    const char = source.code[i];
    if (char === '(' || char === '[' || char === '{') {
      depth++;
    } else if (char === ')' || char === ']' || char === '}') {
      depth--;
      if (depth === 0) {
        push(i);
        return { end: i, args };
      }
    } else if (char === ',' && depth === 1) {
      push(i);
    } else if (char === ';') {
      return null; // Unbalanced call, for example while the user is still typing.
    }
  }
  return null;
}
