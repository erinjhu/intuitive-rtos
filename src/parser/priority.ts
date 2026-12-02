/** Evaluates task priority expressions and ranks tasks. No `eval`, no preprocessor. */
import { cmsisPriority } from './cmsisPriority';
import type { TaskInfo } from './tasks';

export interface LadderEntry {
  line: number;
  taskName: string;
  functionName: string;
  /** Raw C expression, as written. */
  priority: string;
  /** Numeric priority, or null when the expression cannot be resolved. */
  rank: number | null;
  /** True when another task has the same numeric priority. */
  tied: boolean;
}

export interface PriorityLadder {
  /** Highest priority first; ties keep source order. */
  resolved: LadderEntry[];
  /** Tasks with unresolved priorities, in source order. */
  unresolved: LadderEntry[];
}

const TOKEN = /\s*(?:(0[xX][\da-fA-F]+|\d+)[uUlL]*(?!\w)|([A-Za-z_]\w*)|([()+-]))/y;
/** `(UBaseType_t)` and similar casts do not change the value. */
const CAST = /\(\s*(?:\w+_t|\w+Type)\s*\)/g;

/**
 * Handles integers, `tskIDLE_PRIORITY`, CMSIS `osPriority*` names, `+`, `-` and parentheses.
 * Returns null for anything else, including other macros and negative results.
 */
export function evaluatePriority(priorityExpr: string): number | null {
  const tokens = tokenize(priorityExpr.replace(CAST, ' '));
  if (!tokens) {
    return null;
  }
  let position = 0;

  const term = (): number | null => {
    const token = tokens[position++];
    if (typeof token === 'number') {
      return token;
    }
    if (token !== '(') {
      return null;
    }
    const value = sum();
    return tokens[position++] === ')' ? value : null;
  };

  const sum = (): number | null => {
    let value = term();
    while (value !== null && (tokens[position] === '+' || tokens[position] === '-')) {
      const sign = tokens[position++] === '+' ? 1 : -1;
      const next = term();
      value = next === null ? null : value + sign * next;
    }
    return value;
  };

  const result = sum();
  return result !== null && position === tokens.length && result >= 0 ? result : null;
}

function tokenize(expression: string): (number | string)[] | null {
  const source = expression.trim();
  const tokens: (number | string)[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const match = TOKEN.exec(source);
    if (!match) {
      return null;
    }
    const [, integer, identifier, operator] = match;
    if (integer !== undefined) {
      // C reads a leading zero as octal.
      const octal = /^0\d+$/.test(integer);
      if (octal && /[89]/.test(integer)) {
        return null;
      }
      tokens.push(octal ? parseInt(integer, 8) : Number(integer));
    } else if (identifier !== undefined) {
      const level = identifier === 'tskIDLE_PRIORITY' ? 0 : cmsisPriority(identifier);
      if (level === null) {
        return null;
      }
      tokens.push(level);
    } else {
      tokens.push(operator);
    }
  }
  return tokens;
}

export function buildPriorityLadder(tasks: readonly TaskInfo[]): PriorityLadder {
  const entries: LadderEntry[] = tasks.map((task) => ({
    line: task.line,
    taskName: task.taskName,
    functionName: task.functionName,
    priority: task.priority,
    rank: evaluatePriority(task.priority),
    tied: false,
  }));

  const resolved = entries.filter((entry) => entry.rank !== null);
  for (const entry of resolved) {
    entry.tied = resolved.some((other) => other !== entry && other.rank === entry.rank);
  }
  // The sort is stable and the input is in source order, so ties need no second key.
  resolved.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));

  return { resolved, unresolved: entries.filter((entry) => entry.rank === null) };
}
