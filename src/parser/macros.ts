/** Object-like `#define` collection and constant integer evaluation. No `eval`. */

export type MacroTable = ReadonlyMap<string, string>;

/** Resolves `sizeof(<operand>)`, or returns null if the type is unknown. */
export type SizeOf = (operand: string) => number | null;

const CAST = /\(\s*(?:\w+_t|\w+Type)\s*\)/g;
const SIZEOF = /\bsizeof\s*\(([^()]*)\)/g;
const TOKEN = /\s*(?:(0[xX][\da-fA-F]+|\d+)[uUlL]*(?![\w.])|([A-Za-z_]\w*)|([()+\-*/]))/y;
/** Guards against macros that expand without limit. */
const MAX_TOKENS = 500;

/**
 * Takes source with comments removed but directives kept, headers first.
 * A name with conflicting definitions (for example in `#ifdef` branches) is left out.
 * `#ifndef NAME` defaults apply only when nothing else defines the name.
 */
export function collectMacros(units: readonly string[]): MacroTable {
  const definitions = new Map<string, Set<string>>();
  const defaults = new Map<string, Set<string>>();

  for (const unit of units) {
    let guard: string | undefined;
    for (const line of unit.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
      const condition = /^\s*#\s*(?:ifndef\s+|if\s+!\s*defined\s*\(?\s*)(\w+)/.exec(line);
      if (condition) {
        guard = condition[1];
        continue;
      }
      // A `(` directly after the name makes it a function-like macro, which is skipped.
      const define = /^\s*#\s*define\s+([A-Za-z_]\w*)(?!\w|\()(.*)$/.exec(line);
      if (define) {
        const [, name, body] = define;
        const target = name === guard ? defaults : definitions;
        target.set(name, (target.get(name) ?? new Set()).add(body.trim()));
      }
      if (/^\s*#\s*endif/.test(line)) {
        guard = undefined;
      }
    }
  }

  const macros = new Map<string, string>();
  for (const [name, bodies] of [...defaults, ...definitions]) {
    if (bodies.size === 1) {
      macros.set(name, [...bodies][0]);
    } else {
      macros.delete(name);
    }
  }
  return macros;
}

/**
 * Evaluates integers, macros, `sizeof`, `+ - * /` and parentheses.
 * Macros are substituted as text, as the preprocessor does. Returns null if anything is unknown.
 */
export function evaluateConstant(
  expression: string,
  macros: MacroTable = new Map(),
  sizeOf: SizeOf = () => null,
): number | null {
  const tokens: (number | string)[] = [];
  if (!expand(expression, macros, sizeOf, tokens, new Set())) {
    return null;
  }
  return calculate(tokens);
}

function expand(
  expression: string,
  macros: MacroTable,
  sizeOf: SizeOf,
  tokens: (number | string)[],
  expanding: Set<string>,
): boolean {
  let unknownSize = false;
  const source = expression
    .replace(SIZEOF, (_, operand: string) => {
      const size = sizeOf(operand);
      unknownSize ||= size === null;
      return ` ${size} `;
    })
    .replace(CAST, ' ')
    .trim();

  const pattern = new RegExp(TOKEN);
  while (!unknownSize && pattern.lastIndex < source.length) {
    const match = pattern.exec(source);
    if (!match || tokens.length > MAX_TOKENS) {
      return false;
    }
    const [, integer, identifier, operator] = match;
    if (integer !== undefined) {
      // C reads a leading zero as octal.
      tokens.push(/^0\d/.test(integer) ? parseInt(integer, 8) : Number(integer));
    } else if (operator !== undefined) {
      tokens.push(operator);
    } else {
      const body = macros.get(identifier);
      if (body === undefined || expanding.has(identifier)) {
        return false;
      }
      expanding.add(identifier);
      if (!expand(body, macros, sizeOf, tokens, expanding)) {
        return false;
      }
      expanding.delete(identifier);
    }
  }
  return !unknownSize;
}

function calculate(tokens: readonly (number | string)[]): number | null {
  let position = 0;

  const operand = (): number => {
    const token = tokens[position++];
    if (typeof token === 'number') {
      return token;
    }
    if (token === '-' || token === '+') {
      return (token === '-' ? -1 : 1) * operand();
    }
    if (token !== '(') {
      return NaN;
    }
    const value = sum();
    return tokens[position++] === ')' ? value : NaN;
  };

  const product = (): number => {
    let value = operand();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const divide = tokens[position++] === '/';
      const next = operand();
      value = divide ? Math.trunc(value / next) : value * next;
    }
    return value;
  };

  const sum = (): number => {
    let value = product();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const sign = tokens[position++] === '+' ? 1 : -1;
      value += sign * product();
    }
    return value;
  };

  const result = sum();
  return Number.isFinite(result) && position === tokens.length ? result : null;
}
